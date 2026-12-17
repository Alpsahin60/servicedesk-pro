"use server"

import bcrypt from "bcryptjs"
import { z } from "zod"
import { prisma } from "@/lib/prisma"
import { getCurrentUser } from "@/lib/session"
import { audit } from "@/lib/audit"
import { hashPassword, newPasswordSchema } from "@/lib/password"
import { isBlocked, recordFailure, resetFailures } from "@/lib/rate-limit"
import { BAD_REQUEST, RATE_LIMITED, UNAUTHORIZED, fieldErrorsOf, isFormData, type FormState } from "@/lib/tickets"

const schema = z
  .object({
    currentPassword: z.string().min(1, "Required").max(128),
    newPassword: newPasswordSchema,
    confirmPassword: z.string(),
  })
  .refine((v) => v.newPassword === v.confirmPassword, { path: ["confirmPassword"], message: "Passwords do not match" })
  .refine((v) => v.newPassword !== v.currentPassword, { path: ["newPassword"], message: "Must differ from the current password" })

export async function changePassword(_prev: FormState, formData: FormData): Promise<FormState> {
  const user = await getCurrentUser()
  if (!user) return UNAUTHORIZED
  if (!isFormData(formData)) return BAD_REQUEST

  const parsed = schema.safeParse({
    currentPassword: formData.get("currentPassword"),
    newPassword: formData.get("newPassword"),
    confirmPassword: formData.get("confirmPassword"),
  })
  if (!parsed.success) return fieldErrorsOf(parsed.error)

  // Das bisherige Passwort darf nicht unbegrenzt erraten werden (z. B. mit gestohlener Session).
  const key = `pwchange:${user.id}`
  if (isBlocked(key)) return { ...RATE_LIMITED("failed attempts"), error: "Too many failed attempts. Please try again later." }

  const record = await prisma.user.findUnique({ where: { id: user.id }, select: { password: true } })
  const valid = record?.password ? await bcrypt.compare(parsed.data.currentPassword, record.password) : false
  if (!valid) {
    recordFailure(key)
    return { error: "The current password is wrong.", code: "invalid", fieldErrors: { currentPassword: ["Wrong password"] } }
  }
  resetFailures(key)

  const hash = await hashPassword(parsed.data.newPassword)
  await prisma.$transaction(async (tx) => {
    // passwordChangedAt macht alle bisher ausgestellten Sessions ungültig (siehe jwt-Callback).
    await tx.user.update({ where: { id: user.id }, data: { password: hash, passwordChangedAt: new Date() } })
    await audit(tx, user.id, "user.password_changed", "user", user.id)
  })
  return { ok: true }
}
