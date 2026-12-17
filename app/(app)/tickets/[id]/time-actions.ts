"use server"

import { revalidatePath } from "next/cache"
import { prisma } from "@/lib/prisma"
import { audit } from "@/lib/audit"
import { getCurrentUser, isStaff } from "@/lib/session"
import { timeEntrySchema } from "@/lib/time-entries"
import { BAD_REQUEST, FORBIDDEN, NOT_FOUND, UNAUTHORIZED, fieldErrorsOf, isFormData, parseId, type FormState } from "@/lib/tickets"

/** Zeit auf ein Ticket buchen. Nur Mitarbeiter; Einträge werden nur angefügt, nie geändert (nachvollziehbar für die Abrechnung). */
export async function addTimeEntry(rawTicketId: unknown, _prev: FormState, formData: FormData): Promise<FormState> {
  const user = await getCurrentUser()
  if (!user) return UNAUTHORIZED
  if (!isStaff(user)) return FORBIDDEN
  const ticketId = parseId(rawTicketId)
  if (!ticketId) return NOT_FOUND
  if (!isFormData(formData)) return BAD_REQUEST

  const parsed = timeEntrySchema.safeParse({
    minutes: formData.get("minutes"),
    note: formData.get("note"),
    billable: formData.get("billable") ?? "off",
  })
  if (!parsed.success) return fieldErrorsOf(parsed.error)

  const ticket = await prisma.ticket.findUnique({ where: { id: ticketId }, select: { id: true } })
  if (!ticket) return NOT_FOUND

  await prisma.$transaction(async (tx) => {
    const entry = await tx.timeEntry.create({
      data: { ticketId: ticket.id, userId: user.id, ...parsed.data },
      select: { id: true },
    })
    await audit(tx, user.id, "time.added", "ticket", ticket.id, { entryId: entry.id, minutes: parsed.data.minutes, billable: parsed.data.billable })
  })
  revalidatePath(`/tickets/${ticket.id}`)
  return { ok: true }
}
