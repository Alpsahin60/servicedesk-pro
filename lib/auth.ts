import { NextAuthOptions } from "next-auth"
import CredentialsProvider from "next-auth/providers/credentials"
import { PrismaAdapter } from "@next-auth/prisma-adapter"
import { z } from "zod"
import bcrypt from "bcryptjs"
import { prisma } from "./prisma"
import { audit } from "./audit"
import { LOGIN_MAX_FAILURES, LOGIN_MAX_FAILURES_PER_IP, isBlocked, recordFailure, resetFailures } from "./rate-limit"

const SESSION_MAX_AGE_S = 8 * 60 * 60 // 8 Stunden
const ROLE_RECHECK_MS = 5 * 60 * 1000 // Rolle höchstens alle 5 Minuten neu aus der DB laden

const credentialsSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(254),
  password: z.string().min(1).max(128), // bcrypt verarbeitet ohnehin nur 72 Bytes
})

// Vergleich gegen einen Dummy-Hash, wenn der Benutzer nicht existiert:
// so dauert die Antwort gleich lang und verrät nicht, ob die E-Mail bekannt ist.
let dummyHash: string | undefined
const getDummyHash = () => (dummyHash ??= bcrypt.hashSync("dummy-password-for-timing", 10))

export async function authorizeCredentials(raw: unknown, clientIp?: string) {
  const parsed = credentialsSchema.safeParse(raw)
  if (!parsed.success) return null

  const { email, password } = parsed.data
  // Zähler pro Konto (gegen Raten eines Passworts) und, nur mit vertrauenswürdiger IP, pro Adresse
  // (gegen Durchprobieren vieler Konten). Ohne verlässliche IP gäbe es sonst einen gemeinsamen Zähler
  // für alle Besucher, und ein Fremder könnte mit fünf Fehlversuchen alle aussperren.
  const emailKey = `login:email:${email}`
  const ipKey = clientIp ? `login:ip:${clientIp}` : null
  if (isBlocked(emailKey) || (ipKey && isBlocked(ipKey, Date.now(), LOGIN_MAX_FAILURES_PER_IP))) {
    throw new Error("TooManyAttempts")
  }

  const user = await prisma.user.findUnique({ where: { email } })
  const isCorrectPassword = await bcrypt.compare(password, user?.password ?? getDummyHash())

  if (!user || !isCorrectPassword) {
    const failures = recordFailure(emailKey)
    if (ipKey) recordFailure(ipKey)
    // Protokoll nur für existierende Konten (begrenzt das Wachstum) und nie mit eingegebenen Werten:
    // in das E-Mail-Feld wird manchmal versehentlich ein Passwort getippt.
    if (user) {
      await audit(prisma, user.id, "auth.login_failed", "user", user.id)
      if (failures === LOGIN_MAX_FAILURES) await audit(prisma, user.id, "auth.locked", "user", user.id)
    }
    return null
  }

  resetFailures(emailKey)
  if (ipKey) resetFailures(ipKey)
  await audit(prisma, user.id, "auth.login_success", "user", user.id)
  return { id: user.id, name: user.name, email: user.email, image: user.image, role: user.role }
}

export const authOptions: NextAuthOptions = {
  adapter: PrismaAdapter(prisma),
  session: { strategy: "jwt", maxAge: SESSION_MAX_AGE_S },
  pages: {
    signIn: "/login",
  },
  providers: [
    CredentialsProvider({
      name: "credentials",
      credentials: {
        email: { label: "Email", type: "email" },
        password: { label: "Password", type: "password" },
      },
      async authorize(credentials, req) {
        // x-forwarded-for ist vom Client fälschbar und nur hinter einem eigenen Reverse-Proxy glaubwürdig.
        let ip: string | undefined
        if (process.env.TRUST_PROXY === "1") {
          const forwarded = req?.headers?.["x-forwarded-for"]
          ip = (Array.isArray(forwarded) ? forwarded[0] : forwarded)?.split(",")[0]?.trim() || undefined
        }
        return authorizeCredentials(credentials, ip)
      },
    }),
  ],
  callbacks: {
    async jwt({ token, user }) {
      const now = Date.now()
      if (user) {
        token.role = user.role
        token.checkedAt = now
        return token
      }
      // Rolle regelmässig gegen die DB prüfen: Entzogene Rechte oder gelöschte Konten
      // sollen nicht bis zum Ablauf der Session weiterwirken.
      if (token.sub && now - (token.checkedAt ?? 0) > ROLE_RECHECK_MS) {
        const current = await prisma.user.findUnique({
          where: { id: token.sub },
          select: { role: true, passwordChangedAt: true },
        })
        // Konto gelöscht oder Passwort nach Ausstellung der Session geändert: Session ungültig.
        const issuedAtMs = Number(token.iat ?? 0) * 1000
        if (!current || (current.passwordChangedAt && current.passwordChangedAt.getTime() > issuedAtMs)) {
          return { ...token, role: undefined, sub: undefined, expired: true }
        }
        token.role = current.role
        token.checkedAt = now
      }
      return token
    },
    async session({ session, token }) {
      if (!token.sub || !token.role) {
        // Konto gelöscht: Session wird ungültig.
        return { ...session, user: undefined as never }
      }
      session.user.role = token.role
      session.user.id = token.sub
      return session
    },
  },
}
