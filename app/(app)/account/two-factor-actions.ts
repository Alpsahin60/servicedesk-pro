"use server"

import bcrypt from "bcryptjs"
import { z } from "zod"
import { prisma } from "@/lib/prisma"
import { getCurrentUser } from "@/lib/session"
import { confirmSetup, disable, startSetup, twoFactorRequiredFor } from "@/lib/two-factor"
import { isBlocked, recordFailure, resetFailures } from "@/lib/rate-limit"
import { BAD_REQUEST, FORBIDDEN, RATE_LIMITED, UNAUTHORIZED, fieldErrorsOf, isFormData, type FormState } from "@/lib/tickets"

export async function startTwoFactor(): Promise<FormState> {
  const user = await getCurrentUser()
  if (!user) return UNAUTHORIZED
  const record = await prisma.user.findUnique({ where: { id: user.id }, select: { totpEnabled: true } })
  // Ein aktiver zweiter Faktor wird nicht stillschweigend ersetzt: erst ausschalten, dann neu einrichten.
  if (record?.totpEnabled) return { error: "Two-factor authentication is already on.", code: "invalid" }
  const { secret, uri } = await startSetup(user.id, user.email || user.id)
  return { ok: true, payload: { secret, uri } }
}

const codeSchema = z.object({ code: z.string().trim().regex(/^\d{6}$/, "Please enter the 6 digits from your app") })

export async function confirmTwoFactor(_prev: FormState, formData: FormData): Promise<FormState> {
  const user = await getCurrentUser()
  if (!user) return UNAUTHORIZED
  if (!isFormData(formData)) return BAD_REQUEST
  const parsed = codeSchema.safeParse({ code: formData.get("code") })
  if (!parsed.success) return fieldErrorsOf(parsed.error)

  const key = `totp-setup:${user.id}`
  if (isBlocked(key)) return RATE_LIMITED("attempts")
  const codes = await confirmSetup(user.id, parsed.data.code)
  if (!codes) {
    recordFailure(key)
    return { error: "That code is not valid. Check the time on your device and try again.", code: "invalid", fieldErrors: { code: ["Invalid code"] } }
  }
  resetFailures(key)
  return { ok: true, payload: { recoveryCodes: codes } }
}

const disableSchema = z.object({ password: z.string().min(1).max(128) })

export async function disableTwoFactor(_prev: FormState, formData: FormData): Promise<FormState> {
  const user = await getCurrentUser()
  if (!user) return UNAUTHORIZED
  // Wo der zweite Faktor Pflicht ist, darf ihn niemand selbst ausschalten.
  if (twoFactorRequiredFor(user.role)) return FORBIDDEN
  if (!isFormData(formData)) return BAD_REQUEST
  const parsed = disableSchema.safeParse({ password: formData.get("password") })
  if (!parsed.success) return fieldErrorsOf(parsed.error)

  const key = `totp-disable:${user.id}`
  if (isBlocked(key)) return RATE_LIMITED("attempts")
  const record = await prisma.user.findUnique({ where: { id: user.id }, select: { password: true } })
  const valid = record?.password ? await bcrypt.compare(parsed.data.password, record.password) : false
  if (!valid) {
    recordFailure(key)
    return { error: "The password is wrong.", code: "invalid", fieldErrors: { password: ["Wrong password"] } }
  }
  resetFailures(key)
  await disable(user.id)
  return { ok: true }
}
