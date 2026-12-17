"use server"

import { revalidatePath } from "next/cache"
import { prisma } from "@/lib/prisma"
import { isStaff, requireUserForAction } from "@/lib/session"
import {
  MAX_COMMENTS_PER_HOUR,
  commentSchema,
  fieldErrorsOf,
  ticketScope,
  updateTicketSchema,
  type FormState,
} from "@/lib/tickets"

export async function addComment(ticketId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUserForAction()

  const parsed = commentSchema.safeParse({ content: formData.get("content") })
  if (!parsed.success) return fieldErrorsOf(parsed.error)

  // Zugriff prüfen: Kommentieren darf nur, wer das Ticket auch sehen darf.
  const ticket = await prisma.ticket.findFirst({ where: { id: ticketId, ...ticketScope(user) }, select: { id: true } })
  if (!ticket) return { error: "Ticket not found." }

  const recent = await prisma.comment.count({
    where: { authorId: user.id, createdAt: { gte: new Date(Date.now() - 60 * 60 * 1000) } },
  })
  if (recent >= MAX_COMMENTS_PER_HOUR) return { error: "Too many comments recently. Please try again later." }

  await prisma.comment.create({
    data: { content: parsed.data.content, ticketId: ticket.id, authorId: user.id },
  })
  revalidatePath(`/tickets/${ticket.id}`)
  return { ok: true }
}

export async function updateTicket(ticketId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUserForAction()
  // Status, Priorität und Zuweisung ändern nur AGENT und ADMIN.
  if (!isStaff(user)) return { error: "You are not allowed to change this ticket." }

  const parsed = updateTicketSchema.safeParse({
    status: formData.get("status"),
    priority: formData.get("priority"),
    assigneeId: formData.get("assigneeId") ?? "",
  })
  if (!parsed.success) return fieldErrorsOf(parsed.error)

  const { status, priority, assigneeId } = parsed.data

  const ticket = await prisma.ticket.findUnique({ where: { id: ticketId }, select: { id: true } })
  if (!ticket) return { error: "Ticket not found." }

  if (assigneeId) {
    // Nur Mitarbeiter (AGENT/ADMIN) dürfen Tickets bearbeiten.
    const assignee = await prisma.user.findFirst({
      where: { id: assigneeId, role: { in: ["AGENT", "ADMIN"] } },
      select: { id: true },
    })
    if (!assignee) return { error: "Invalid assignee.", fieldErrors: { assigneeId: ["Invalid assignee"] } }
  }

  await prisma.ticket.update({
    where: { id: ticket.id },
    data: { status, priority, assigneeId: assigneeId || null },
  })
  revalidatePath(`/tickets/${ticket.id}`)
  revalidatePath("/tickets")
  return { ok: true }
}
