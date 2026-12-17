import { NextAuthOptions } from "next-auth"
import CredentialsProvider from "next-auth/providers/credentials"
import { PrismaAdapter } from "@next-auth/prisma-adapter"
import { z } from "zod"
import bcrypt from "bcryptjs"
import { prisma } from "./prisma"
import { isBlocked, recordFailure, resetFailures } from "./rate-limit"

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

export async function authorizeCredentials(raw: unknown, clientIp = "unknown") {
  const parsed = credentialsSchema.safeParse(raw)
  if (!parsed.success) return null

  const { email, password } = parsed.data
  // Zwei Zähler: pro Konto (gegen Raten eines Passworts) und pro IP (gegen Durchprobieren vieler Konten).
  const keys = [`login:email:${email}`, `login:ip:${clientIp}`]
  if (keys.some((key) => isBlocked(key))) {
    throw new Error("TooManyAttempts")
  }

  const user = await prisma.user.findUnique({ where: { email } })
  const isCorrectPassword = await bcrypt.compare(password, user?.password ?? getDummyHash())

  if (!user || !isCorrectPassword) {
    keys.forEach((key) => recordFailure(key))
    return null
  }

  keys.forEach(resetFailures)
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
        const forwarded = req?.headers?.["x-forwarded-for"]
        const ip = (Array.isArray(forwarded) ? forwarded[0] : forwarded)?.split(",")[0]?.trim()
        return authorizeCredentials(credentials, ip || "unknown")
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
