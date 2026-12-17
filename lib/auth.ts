import { NextAuthOptions } from "next-auth"
import CredentialsProvider from "next-auth/providers/credentials"
import { PrismaAdapter } from "@next-auth/prisma-adapter"
import { z } from "zod"
import bcrypt from "bcryptjs"
import { prisma } from "./prisma"
import { audit } from "./audit"
import { BCRYPT_COST } from "./password"
import { verifySecondFactor } from "./two-factor"
import { LOGIN_MAX_FAILURES, LOGIN_MAX_FAILURES_PER_IP, clientIpFromForwarded, isBlocked, recordFailure, resetFailures } from "./rate-limit"

export const SESSION_MAX_AGE_S = 8 * 60 * 60 // 8 Stunden, gilt auch als absolute Höchstdauer

const credentialsSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(254),
  password: z.string().min(1).max(128), // bcrypt verarbeitet ohnehin nur 72 Bytes
  code: z.string().trim().max(32).optional(), // zweiter Faktor, falls aktiviert
})

// Vergleich gegen einen Dummy-Hash, wenn der Benutzer nicht existiert:
// so dauert die Antwort gleich lang und verrät nicht, ob die E-Mail bekannt ist.
let dummyHash: string | undefined
const getDummyHash = () => (dummyHash ??= bcrypt.hashSync("dummy-password-for-timing", BCRYPT_COST))

export async function authorizeCredentials(raw: unknown, clientIp?: string) {
  const parsed = credentialsSchema.safeParse(raw)
  if (!parsed.success) return null

  const { email, password, code } = parsed.data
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

  // Zweiter Faktor erst NACH dem richtigen Passwort verlangen: so verrät die Anmeldung nicht, welche Konten ihn nutzen.
  if (user.totpEnabled) {
    if (!code) throw new Error("TotpRequired")
    if (!(await verifySecondFactor(user, code))) {
      // Falsche Codes zählen wie falsche Passwörter und führen zur Sperre.
      const failures = recordFailure(emailKey)
      if (ipKey) recordFailure(ipKey)
      await audit(prisma, user.id, "auth.totp_failed", "user", user.id)
      if (failures === LOGIN_MAX_FAILURES) await audit(prisma, user.id, "auth.locked", "user", user.id)
      return null
    }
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
        // TRUST_PROXY = Anzahl eigener Reverse-Proxys vor der App (0/leer = X-Forwarded-For nicht verwenden).
        const forwarded = req?.headers?.["x-forwarded-for"]
        const ip = clientIpFromForwarded(
          Array.isArray(forwarded) ? forwarded.join(",") : forwarded,
          Number(process.env.TRUST_PROXY) || 0,
        )
        return authorizeCredentials(credentials, ip)
      },
    }),
  ],
  callbacks: {
    async jwt({ token, user }) {
      if (user) {
        // Beim Anmelden einmalig gesetzt und danach nie überschrieben (NextAuth erneuert iat/exp bei jeder Session-Abfrage).
        token.role = user.role
        token.loginAt = Date.now()
      }
      return token
    },
    async session({ session, token }) {
      session.loginAt = token.loginAt
      if (token.sub) session.user.id = token.sub
      if (token.role) session.user.role = token.role
      return session
    },
  },
}
