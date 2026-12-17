import { getServerSession } from "next-auth"
import { redirect } from "next/navigation"
import { SESSION_MAX_AGE_S, authOptions } from "@/lib/auth"
import { prisma } from "@/lib/prisma"
import { ROLES as ROLE_LIST, isStaffRole } from "@/lib/domain"

export type Role = "ADMIN" | "AGENT" | "USER"
const ROLES: readonly string[] = ROLE_LIST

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
  // Absolute Höchstdauer ab Anmeldung, unabhängig davon, wie oft das Token erneuert wurde.
  const loginAt = session?.loginAt ?? 0
  if (Date.now() - loginAt > SESSION_MAX_AGE_S * 1000) return null
  const user = await prisma.user.findUnique({
    where: { id },
    select: { id: true, role: true, name: true, email: true, passwordChangedAt: true },
  })
  if (!user || !ROLES.includes(user.role)) return null
  // Passwort nach der Anmeldung geändert: diese Sitzung ist ungültig (auch bei gestohlenen Cookies).
  if (user.passwordChangedAt && user.passwordChangedAt.getTime() > loginAt) return null
  return { id: user.id, role: user.role as Role, name: user.name, email: user.email }
}

/** Für Seiten: ohne gültige Anmeldung zur Login-Seite. */
export async function requireUser(): Promise<CurrentUser> {
  const user = await getCurrentUser()
  if (!user) redirect("/login")
  return user
}

export const isStaff = (user: Pick<CurrentUser, "role">) => isStaffRole(user.role)
