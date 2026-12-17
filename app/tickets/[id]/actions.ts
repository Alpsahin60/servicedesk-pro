"use server"

import { revalidatePath } from "next/cache"
import { prisma } from "@/lib/prisma"
import { audit } from "@/lib/audit"
import { canTransition, computePriority, dueAtFor, type Level } from "@/lib/sla"
import { getCurrentUser, isStaff } from "@/lib/session"
import {
  FORBIDDEN,
  MAX_COMMENTS_PER_HOUR,
  NOT_FOUND,
  RATE_LIMITED,
  UNAUTHORIZED,
  commentSchema,
  fieldErrorsOf,
  ticketScope,
  updateTicketSchema,
  type FormState,
} from "@/lib/tickets"

export async function addComment(ticketId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const user = await getCurrentUser()
  if (!user) return UNAUTHORIZED

  const parsed = commentSchema.safeParse({ content: formData.get("content") })
  if (!parsed.success) return fieldErrorsOf(parsed.error)

  // Zugriff prüfen: Kommentieren darf nur, wer das Ticket auch sehen darf.
  const ticket = await prisma.ticket.findFirst({ where: { id: ticketId, ...ticketScope(user) }, select: { id: true } })
  if (!ticket) return NOT_FOUND

  const recent = await prisma.comment.count({
    where: { authorId: user.id, createdAt: { gte: new Date(Date.now() - 60 * 60 * 1000) } },
  })
  if (recent >= MAX_COMMENTS_PER_HOUR) return RATE_LIMITED("comments")

  await prisma.$transaction(async (tx) => {
    const comment = await tx.comment.create({
      data: { content: parsed.data.content, ticketId: ticket.id, authorId: user.id },
      select: { id: true },
    })
    await audit(tx, user.id, "comment.added", "ticket", ticket.id, { commentId: comment.id })
  })
  revalidatePath(`/tickets/${ticket.id}`)
  return { ok: true }
}

export async function updateTicket(ticketId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const user = await getCurrentUser()
  if (!user) return UNAUTHORIZED
  // Status, Auswirkung, Dringlichkeit und Zuweisung ändern nur AGENT und ADMIN.
  if (!isStaff(user)) return FORBIDDEN

  const parsed = updateTicketSchema.safeParse({
    status: formData.get("status"),
    impact: formData.get("impact"),
    urgency: formData.get("urgency"),
    assigneeId: formData.get("assigneeId") ?? "",
    reason: formData.get("reason") ?? "",
  })
  if (!parsed.success) return fieldErrorsOf(parsed.error)
  const input = parsed.data

  const ticket = await prisma.ticket.findUnique({
    where: { id: ticketId },
    select: { id: true, status: true, impact: true, urgency: true, priority: true, assigneeId: true, createdAt: true, resolvedAt: true },
  })
  if (!ticket) return NOT_FOUND

  if (!canTransition(ticket.status, input.status)) {
    return { error: `Status cannot change from ${ticket.status} to ${input.status}.`, code: "invalid", fieldErrors: { status: ["Transition not allowed"] } }
  }

  const newAssigneeId = input.assigneeId || null
  const assigneeChanged = newAssigneeId !== ticket.assigneeId
  if (assigneeChanged && input.reason.length < 3) {
    return { error: "Please give a reason for the new assignment.", code: "invalid", fieldErrors: { reason: ["A reason is required when the assignee changes"] } }
  }
  if (newAssigneeId) {
    // Nur Mitarbeiter (AGENT/ADMIN) dürfen Tickets bearbeiten.
    const assignee = await prisma.user.findFirst({
      where: { id: newAssigneeId, role: { in: ["AGENT", "ADMIN"] } },
      select: { id: true },
    })
    if (!assignee) return { error: "Invalid assignee.", code: "invalid", fieldErrors: { assigneeId: ["Invalid assignee"] } }
  }

  const priority = computePriority(input.impact as Level, input.urgency as Level)
  const finished = input.status === "RESOLVED" || input.status === "CLOSED"
  const changed =
    assigneeChanged || input.status !== ticket.status || input.impact !== ticket.impact || input.urgency !== ticket.urgency
  if (!changed) return { ok: true }

  await prisma.$transaction(async (tx) => {
    await tx.ticket.update({
      where: { id: ticket.id },
      data: {
        status: input.status,
        impact: input.impact,
        urgency: input.urgency,
        priority,
        dueAt: dueAtFor(priority, ticket.createdAt),
        assigneeId: newAssigneeId,
        resolvedAt: finished ? (ticket.resolvedAt ?? new Date()) : null,
      },
    })
    if (assigneeChanged) {
      await tx.assignmentLog.create({
        data: { ticketId: ticket.id, fromId: ticket.assigneeId, toId: newAssigneeId, reason: input.reason, actorId: user.id },
      })
      await audit(tx, user.id, "ticket.assigned", "ticket", ticket.id, { from: ticket.assigneeId, to: newAssigneeId })
    }
    if (input.status !== ticket.status) {
      await audit(tx, user.id, "ticket.status_changed", "ticket", ticket.id, { from: ticket.status, to: input.status })
    }
    if (priority !== ticket.priority) {
      await audit(tx, user.id, "ticket.priority_changed", "ticket", ticket.id, {
        from: ticket.priority, to: priority, impact: input.impact, urgency: input.urgency,
      })
    }
  })
  revalidatePath(`/tickets/${ticket.id}`)
  revalidatePath("/tickets")
  return { ok: true }
}
