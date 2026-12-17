"use server"

import { revalidatePath } from "next/cache"
import { prisma } from "@/lib/prisma"
import { audit } from "@/lib/audit"
import { notify } from "@/lib/notify"
import { canTransition, computePriority, dueAtFor, isOverdue, type Level, type PriorityValue } from "@/lib/sla"
import { getCurrentUser, isStaff } from "@/lib/session"
import {
  CONFLICT,
  BAD_REQUEST,
  FORBIDDEN,
  MAX_COMMENTS_PER_HOUR,
  NOT_FOUND,
  RATE_LIMITED,
  UNAUTHORIZED,
  commentSchema,
  fieldErrorsOf,
  isFormData,
  parseId,
  ticketScope,
  updateTicketSchema,
  type FormState,
} from "@/lib/tickets"

const PRIORITY_RANK = { LOW: 0, MEDIUM: 1, HIGH: 2, URGENT: 3 } as const
const rankOf = (p: string) => PRIORITY_RANK[p as keyof typeof PRIORITY_RANK] ?? 0

export async function addComment(rawTicketId: unknown, _prev: FormState, formData: FormData): Promise<FormState> {
  const user = await getCurrentUser()
  if (!user) return UNAUTHORIZED
  // Gebundene Argumente und Formular kommen vom Client: Typ prüfen, bevor sie in eine Abfrage gelangen.
  const ticketId = parseId(rawTicketId)
  if (!ticketId) return NOT_FOUND
  if (!isFormData(formData)) return BAD_REQUEST

  const parsed = commentSchema.safeParse({ content: formData.get("content") })
  if (!parsed.success) return fieldErrorsOf(parsed.error)

  // Zugriff prüfen: Kommentieren darf nur, wer das Ticket auch sehen darf.
  const ticket = await prisma.ticket.findFirst({
    where: { id: ticketId, ...ticketScope(user) },
    select: { id: true, title: true, status: true, creatorId: true, assigneeId: true, priority: true, firstResponseAt: true },
  })
  if (!ticket) return NOT_FOUND

  if (ticket.status === "CLOSED" && !isStaff(user)) {
    return { error: "This ticket is closed. Please create a new ticket.", code: "invalid" }
  }

  const recent = await prisma.comment.count({
    where: { authorId: user.id, createdAt: { gte: new Date(Date.now() - 60 * 60 * 1000) } },
  })
  if (recent >= MAX_COMMENTS_PER_HOUR) return RATE_LIMITED("comments")

  const now = new Date()
  await prisma.$transaction(async (tx) => {
    const comment = await tx.comment.create({
      data: { content: parsed.data.content, ticketId: ticket.id, authorId: user.id },
      select: { id: true },
    })
    await audit(tx, user.id, "comment.added", "ticket", ticket.id, { commentId: comment.id })

    // Erste Antwort eines Mitarbeiters = Reaktionszeit.
    if (isStaff(user) && !ticket.firstResponseAt) {
      await tx.ticket.update({ where: { id: ticket.id }, data: { firstResponseAt: now } })
    }

    // Der Ersteller antwortet auf ein gelöstes Ticket: es ist offenbar nicht gelöst, also wieder in Bearbeitung.
    if (ticket.status === "RESOLVED" && user.id === ticket.creatorId) {
      await tx.ticket.update({
        where: { id: ticket.id },
        data: { status: "IN_PROGRESS", resolvedAt: null, dueAt: dueAtFor(ticket.priority as PriorityValue, now) },
      })
      await audit(tx, user.id, "ticket.reopened_by_comment", "ticket", ticket.id)
      if (ticket.assigneeId) await notify(tx, ticket.assigneeId, `Ticket reopened by requester: ${ticket.title}`, `/tickets/${ticket.id}`)
    } else if (ticket.assigneeId && ticket.assigneeId !== user.id) {
      await notify(tx, ticket.assigneeId, `New comment on: ${ticket.title}`, `/tickets/${ticket.id}`)
    }
  })
  revalidatePath(`/tickets/${ticket.id}`)
  return { ok: true }
}

export async function updateTicket(rawTicketId: unknown, _prev: FormState, formData: FormData): Promise<FormState> {
  const user = await getCurrentUser()
  if (!user) return UNAUTHORIZED
  // Status, Auswirkung, Dringlichkeit und Zuweisung ändern nur AGENT und ADMIN.
  if (!isStaff(user)) return FORBIDDEN
  const ticketId = parseId(rawTicketId)
  if (!ticketId) return NOT_FOUND
  if (!isFormData(formData)) return BAD_REQUEST

  const parsed = updateTicketSchema.safeParse({
    status: formData.get("status"),
    impact: formData.get("impact"),
    urgency: formData.get("urgency"),
    assigneeId: formData.get("assigneeId") ?? "",
    reason: formData.get("reason") ?? "",
    reasonCode: formData.get("reasonCode") ?? "OTHER",
    version: formData.get("version") ?? "",
  })
  if (!parsed.success) return fieldErrorsOf(parsed.error)
  const input = parsed.data

  const ticket = await prisma.ticket.findUnique({
    where: { id: ticketId },
    select: {
      id: true, title: true, status: true, impact: true, urgency: true, priority: true, assigneeId: true,
      assignee: { select: { name: true, email: true } },
      dueAt: true, resolvedAt: true, breachedAt: true, firstResponseAt: true, updatedAt: true,
    },
  })
  if (!ticket) return NOT_FOUND

  // Optimistisches Sperren: Wurde das Ticket seit dem Laden der Seite geändert, nichts überschreiben.
  if (ticket.updatedAt.toISOString() !== input.version) return CONFLICT

  if (!canTransition(ticket.status, input.status)) {
    return { error: `Status cannot change from ${ticket.status} to ${input.status}.`, code: "invalid", fieldErrors: { status: ["Transition not allowed"] } }
  }

  const newAssigneeId = input.assigneeId || null
  const assigneeChanged = newAssigneeId !== ticket.assigneeId
  const priority = computePriority(input.impact as Level, input.urgency as Level)
  const priorityLowered = rankOf(priority) < rankOf(ticket.priority)

  // Begründung bei Umleitung und bei Herabstufung (Herabstufung könnte sonst eine Fristverletzung verdecken).
  if ((assigneeChanged || priorityLowered) && input.reason.length < 3) {
    return {
      error: assigneeChanged ? "Please give a reason for the new assignment." : "Please give a reason for lowering the priority.",
      code: "invalid",
      fieldErrors: { reason: ["A reason is required"] },
    }
  }
  // Mitarbeiterrolle nur prüfen, wenn sich die Zuweisung wirklich ändert (sonst blockiert eine veraltete Zuweisung jede Änderung).
  let newAssigneeName: string | null = null
  if (assigneeChanged && newAssigneeId) {
    const assignee = await prisma.user.findFirst({
      where: { id: newAssigneeId, role: { in: ["AGENT", "ADMIN"] } },
      select: { id: true, name: true, email: true },
    })
    newAssigneeName = assignee ? assignee.name || assignee.email : null
    if (!assignee) return { error: "Invalid assignee.", code: "invalid", fieldErrors: { assigneeId: ["Invalid assignee"] } }
  }

  const finished = input.status === "RESOLVED" || input.status === "CLOSED"
  const wasFinished = ticket.status === "RESOLVED" || ticket.status === "CLOSED"
  const reopened = wasFinished && !finished
  const changed =
    assigneeChanged || input.status !== ticket.status || input.impact !== ticket.impact || input.urgency !== ticket.urgency
  if (!changed) return { ok: true }

  const now = new Date()
  const result = await prisma.$transaction(async (tx) => {
    // Frist nur bei Prioritätswechsel oder Wiedereröffnung neu setzen; die Uhr startet dann in diesem Moment.
    const restartClock = priority !== ticket.priority || reopened
    const updated = await tx.ticket.updateMany({
      where: { id: ticket.id, updatedAt: ticket.updatedAt },
      data: {
        status: input.status,
        impact: input.impact,
        urgency: input.urgency,
        priority,
        ...(restartClock ? { dueAt: dueAtFor(priority, now) } : {}),
        assigneeId: newAssigneeId,
        resolvedAt: finished ? (ticket.resolvedAt ?? now) : null,
        // Eine eingetretene Fristverletzung bleibt dauerhaft erhalten, auch wenn die Frist danach verschoben wird.
        breachedAt: ticket.breachedAt ?? (isOverdue(ticket, now) ? ticket.dueAt : null),
        firstResponseAt: ticket.firstResponseAt ?? now,
      },
    })
    if (updated.count === 0) return "conflict" as const

    if (assigneeChanged) {
      await tx.assignmentLog.create({
        data: {
          ticketId: ticket.id, fromId: ticket.assigneeId, toId: newAssigneeId,
          reason: input.reason, reasonCode: input.reasonCode, actorId: user.id,
        },
      })
      await audit(tx, user.id, "ticket.assigned", "ticket", ticket.id, { from: ticket.assigneeId, to: newAssigneeId, fromName: ticket.assignee?.name || ticket.assignee?.email || null, toName: newAssigneeName, reasonCode: input.reasonCode, reason: input.reason })
      if (newAssigneeId && newAssigneeId !== user.id) await notify(tx, newAssigneeId, `Ticket assigned to you: ${ticket.title}`, `/tickets/${ticket.id}`)
    }
    if (input.status !== ticket.status) {
      await audit(tx, user.id, "ticket.status_changed", "ticket", ticket.id, { from: ticket.status, to: input.status, reason: input.reason })
    }
    if ((input.impact !== ticket.impact || input.urgency !== ticket.urgency) && priority === ticket.priority) {
      // Auswirkung oder Dringlichkeit geändert, ohne dass die Priorität wechselt: trotzdem nachvollziehbar festhalten.
      await audit(tx, user.id, "ticket.triage_changed", "ticket", ticket.id, { impact: input.impact, urgency: input.urgency, reason: input.reason })
    }
    if (priority !== ticket.priority) {
      await audit(tx, user.id, "ticket.priority_changed", "ticket", ticket.id, {
        from: ticket.priority, to: priority, impact: input.impact, urgency: input.urgency, reason: input.reason,
      })
    }
    return "ok" as const
  })
  if (result === "conflict") return CONFLICT

  revalidatePath(`/tickets/${ticket.id}`)
  revalidatePath("/tickets")
  return { ok: true }
}
