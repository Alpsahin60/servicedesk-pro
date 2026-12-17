"use server"

import { revalidatePath } from "next/cache"
import { z } from "zod"
import { prisma } from "@/lib/prisma"
import { getCurrentUser } from "@/lib/session"
import { audit } from "@/lib/audit"
import { hashPassword, newPasswordSchema } from "@/lib/password"
import { FORBIDDEN, UNAUTHORIZED, fieldErrorsOf, type FormState } from "@/lib/tickets"

const ROLES = ["ADMIN", "AGENT", "USER"] as const

type AdminCheck = { admin: NonNullable<Awaited<ReturnType<typeof getCurrentUser>>>; denied?: undefined } | { admin?: undefined; denied: FormState }

/** Prüft Anmeldung und Rolle frisch aus der DB; verweigerte Zugriffe landen im Prüfprotokoll. */
async function checkAdmin(action: string): Promise<AdminCheck> {
  const user = await getCurrentUser()
  if (!user) return { denied: UNAUTHORIZED }
  if (user.role !== "ADMIN") {
    await audit(prisma, user.id, "access.denied", "admin", action)
    return { denied: FORBIDDEN }
  }
  return { admin: user }
}

const createUserSchema = z.object({
  name: z.string().trim().min(1).max(100),
  email: z.string().trim().toLowerCase().email().max(254),
  role: z.enum(ROLES),
  teamId: z.string().trim().max(64),
  password: newPasswordSchema,
})

export async function createUser(_prev: FormState, formData: FormData): Promise<FormState> {
  const check = await checkAdmin("createUser")
  if (!check.admin) return check.denied
  const admin = check.admin

  const parsed = createUserSchema.safeParse({
    name: formData.get("name"),
    email: formData.get("email"),
    role: formData.get("role"),
    teamId: formData.get("teamId") ?? "",
    password: formData.get("password"),
  })
  if (!parsed.success) return fieldErrorsOf(parsed.error)
  const { name, email, role, teamId, password } = parsed.data

  if (await prisma.user.findUnique({ where: { email }, select: { id: true } })) {
    return { error: "A user with this email already exists.", fieldErrors: { email: ["Already in use"] } }
  }
  if (teamId && !(await prisma.team.findUnique({ where: { id: teamId }, select: { id: true } }))) {
    return { error: "Unknown team.", fieldErrors: { teamId: ["Unknown team"] } }
  }

  const hash = await hashPassword(password)
  await prisma.$transaction(async (tx) => {
    const created = await tx.user.create({
      // Teams gibt es nur für Mitarbeiter; normale Benutzer haben keines.
      data: { name, email, role, password: hash, teamId: role === "USER" ? null : teamId || null },
      select: { id: true },
    })
    await audit(tx, admin.id, "user.created", "user", created.id, { role })
  })
  revalidatePath("/admin")
  return { ok: true }
}

const updateUserSchema = z.object({ role: z.enum(ROLES), teamId: z.string().trim().max(64) })

export async function updateUser(userId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const check = await checkAdmin("updateUser")
  if (!check.admin) return check.denied
  const admin = check.admin

  const parsed = updateUserSchema.safeParse({ role: formData.get("role"), teamId: formData.get("teamId") ?? "" })
  if (!parsed.success) return fieldErrorsOf(parsed.error)
  const { role, teamId } = parsed.data

  const target = await prisma.user.findUnique({ where: { id: userId }, select: { id: true, role: true } })
  if (!target) return { error: "User not found.", code: "not_found" }

  if (target.role === "ADMIN" && role !== "ADMIN") {
    // Verhindert, dass sich das System selbst aussperrt (kein Admin mehr übrig).
    const admins = await prisma.user.count({ where: { role: "ADMIN" } })
    if (admins <= 1) return { error: "The last administrator cannot be demoted." }
    if (target.id === admin.id) return { error: "You cannot remove your own administrator role." }
  }
  if (teamId && !(await prisma.team.findUnique({ where: { id: teamId }, select: { id: true } }))) {
    return { error: "Unknown team." }
  }

  await prisma.$transaction(async (tx) => {
    await tx.user.update({ where: { id: target.id }, data: { role, teamId: role === "USER" ? null : teamId || null } })
    await audit(tx, admin.id, "user.updated", "user", target.id, { from: target.role, to: role })
  })
  revalidatePath("/admin")
  return { ok: true }
}
