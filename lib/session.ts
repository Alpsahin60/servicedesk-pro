import { getServerSession } from "next-auth"
import { redirect } from "next/navigation"
import { authOptions } from "@/lib/auth"
import { prisma } from "@/lib/prisma"

export type Role = "ADMIN" | "AGENT" | "USER"
const ROLES: readonly string[] = ["ADMIN", "AGENT", "USER"]

export type CurrentUser = {
  id: string
  role: Role
  name?: string | null
  email?: string | null
}

/**
 * Liefert den angemeldeten Benutzer oder null.
 * Konto und Rolle kommen bei JEDER Anfrage frisch aus der Datenbank (ein Primärschlüssel-Zugriff):
 * gelöschte Konten und entzogene Rechte wirken sofort, nicht erst beim nächsten Token-Refresh.
 */
export async function getCurrentUser(): Promise<CurrentUser | null> {
  const session = await getServerSession(authOptions)
  const id = session?.user?.id
  if (!id) return null
  const user = await prisma.user.findUnique({ where: { id }, select: { id: true, role: true, name: true, email: true } })
  if (!user || !ROLES.includes(user.role)) return null
  return { id: user.id, role: user.role as Role, name: user.name, email: user.email }
}

/** Für Seiten: ohne gültige Anmeldung zur Login-Seite. */
export async function requireUser(): Promise<CurrentUser> {
  const user = await getCurrentUser()
  if (!user) redirect("/login")
  return user
}

export const isStaff = (user: Pick<CurrentUser, "role">) => user.role !== "USER"
