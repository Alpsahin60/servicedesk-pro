"use server"

import { revalidatePath } from "next/cache"
import { z } from "zod"
import { prisma } from "@/lib/prisma"
import { getCurrentUser } from "@/lib/session"
import { audit, auditThrottled } from "@/lib/audit"
import { pickAssignee } from "@/lib/assignment"
import { notify } from "@/lib/notify"
import { hashPassword, newPasswordSchema } from "@/lib/password"
import { BAD_REQUEST, FORBIDDEN, UNAUTHORIZED, fieldErrorsOf, isFormData, parseId, type FormState } from "@/lib/tickets"

const ROLES = ["ADMIN", "AGENT", "USER"] as const

class LastAdminError extends Error {}

type AdminCheck = { admin: NonNullable<Awaited<ReturnType<typeof getCurrentUser>>>; denied?: undefined } | { admin?: undefined; denied: FormState }

/** Prüft Anmeldung und Rolle frisch aus der DB; verweigerte Zugriffe landen im Prüfprotokoll. */
async function checkAdmin(action: string): Promise<AdminCheck> {
  const user = await getCurrentUser()
  if (!user) return { denied: UNAUTHORIZED }
  if (user.role !== "ADMIN") {
    await auditThrottled(prisma, user.id, "access.denied", "admin", action)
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
  if (!isFormData(formData)) return BAD_REQUEST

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
  try {
    await prisma.$transaction(async (tx) => {
      const created = await tx.user.create({
        // Teams gibt es nur für Mitarbeiter; normale Benutzer haben keines.
        data: { name, email, role, password: hash, teamId: role === "USER" ? null : teamId || null },
        select: { id: true },
      })
      await audit(tx, admin.id, "user.created", "user", created.id, { role })
    })
  } catch (e) {
    // Gleichzeitiges Anlegen derselben E-Mail: die Eindeutigkeit der Datenbank greift, die Antwort bleibt verständlich.
    if ((e as { code?: string }).code === "P2002") {
      return { error: "A user with this email already exists.", code: "invalid", fieldErrors: { email: ["Already in use"] } }
    }
    throw e
  }
  revalidatePath("/admin")
  return { ok: true }
}

const updateUserSchema = z.object({ role: z.enum(ROLES), teamId: z.string().trim().max(64) })

export async function updateUser(rawUserId: unknown, _prev: FormState, formData: FormData): Promise<FormState> {
  const check = await checkAdmin("updateUser")
  if (!check.admin) return check.denied
  const admin = check.admin
  const userId = parseId(rawUserId)
  if (!userId) return { error: "User not found.", code: "not_found" }
  if (!isFormData(formData)) return BAD_REQUEST

  const parsed = updateUserSchema.safeParse({ role: formData.get("role"), teamId: formData.get("teamId") ?? "" })
  if (!parsed.success) return fieldErrorsOf(parsed.error)
  const { role, teamId } = parsed.data

  const target = await prisma.user.findUnique({ where: { id: userId }, select: { id: true, role: true } })
  if (!target) return { error: "User not found.", code: "not_found" }

  if (target.role === "ADMIN" && role !== "ADMIN" && target.id === admin.id) {
    return { error: "You cannot remove your own administrator role.", code: "invalid" }
  }
  if (teamId && !(await prisma.team.findUnique({ where: { id: teamId }, select: { id: true } }))) {
    return { error: "Unknown team.", code: "invalid" }
  }

  const demoted = target.role !== "USER" && role === "USER"
  try {
  await prisma.$transaction(async (tx) => {
    await tx.user.update({ where: { id: target.id }, data: { role, teamId: role === "USER" ? null : teamId || null } })

    // Zählung NACH dem Update und in derselben Transaktion: so können zwei gleichzeitige Herabstufungen
    // den letzten Administrator nicht gemeinsam entfernen (SQLite serialisiert Schreibzugriffe).
    if (target.role === "ADMIN" && role !== "ADMIN" && (await tx.user.count({ where: { role: "ADMIN" } })) === 0) {
      throw new LastAdminError() // rollt die ganze Transaktion zurück
    }

    if (demoted) {
      // Aktive Tickets des bisherigen Mitarbeiters neu verteilen, sonst bleiben sie bei jemandem ohne Zugriff hängen.
      const orphaned = await tx.ticket.findMany({
        where: { assigneeId: target.id, status: { in: ["OPEN", "IN_PROGRESS"] } },
        select: { id: true, title: true, teamId: true },
      })
      for (const t of orphaned) {
        const next = await pickAssignee(tx, t.teamId)
        await tx.ticket.update({ where: { id: t.id }, data: { assigneeId: next } })
        await tx.assignmentLog.create({
          data: { ticketId: t.id, fromId: target.id, toId: next, reason: "Previous assignee no longer has a staff role", reasonCode: "OTHER", automatic: true, actorId: admin.id },
        })
        await audit(tx, admin.id, "ticket.assigned", "ticket", t.id, { from: target.id, to: next, reason: "assignee demoted" })
        if (next) await notify(tx, next, `Ticket reassigned to you: ${t.title}`, `/tickets/${t.id}`)
      }
    }
    await audit(tx, admin.id, "user.updated", "user", target.id, { from: target.role, to: role })
  })
  } catch (e) {
    if (e instanceof LastAdminError) return { error: "The last administrator cannot be demoted.", code: "invalid" }
    throw e
  }
  revalidatePath("/admin")
  return { ok: true }
}
