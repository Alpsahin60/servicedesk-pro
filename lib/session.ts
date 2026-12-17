import { getServerSession } from "next-auth"
import { redirect } from "next/navigation"
import { authOptions } from "@/lib/auth"

export type Role = "ADMIN" | "AGENT" | "USER"
const ROLES: readonly string[] = ["ADMIN", "AGENT", "USER"]

export type CurrentUser = {
  id: string
  role: Role
  name?: string | null
  email?: string | null
}

/** Liefert den angemeldeten Benutzer mit geprüfter Rolle oder null. */
export async function getCurrentUser(): Promise<CurrentUser | null> {
  const session = await getServerSession(authOptions)
  const user = session?.user
  if (!user?.id || !user.role || !ROLES.includes(user.role)) return null
  return { id: user.id, role: user.role as Role, name: user.name, email: user.email }
}

/** Für Seiten: ohne gültige Anmeldung zur Login-Seite. */
export async function requireUser(): Promise<CurrentUser> {
  const user = await getCurrentUser()
  if (!user) redirect("/login")
  return user
}

/** Für Server Actions: ohne gültige Anmeldung Fehler statt Weiterleitung. */
export async function requireUserForAction(): Promise<CurrentUser> {
  const user = await getCurrentUser()
  if (!user) throw new Error("Unauthorized")
  return user
}

export const isStaff = (user: Pick<CurrentUser, "role">) => user.role !== "USER"
