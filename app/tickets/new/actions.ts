"use server"

import { redirect } from "next/navigation"
import { prisma } from "@/lib/prisma"
import { getCurrentUser } from "@/lib/session"
import { audit } from "@/lib/audit"
import { pickAssignee } from "@/lib/assignment"
import { computePriority, dueAtFor } from "@/lib/sla"
import { MAX_TICKETS_PER_HOUR, RATE_LIMITED, UNAUTHORIZED, createTicketSchema, fieldErrorsOf, type FormState } from "@/lib/tickets"

export async function createTicket(_prev: FormState, formData: FormData): Promise<FormState> {
  const user = await getCurrentUser()
  if (!user) return UNAUTHORIZED

  const parsed = createTicketSchema.safeParse({
    title: formData.get("title"),
    description: formData.get("description"),
    impact: formData.get("impact"),
    urgency: formData.get("urgency"),
    categoryId: formData.get("categoryId") ?? "",
  })
  if (!parsed.success) return fieldErrorsOf(parsed.error)

  const { title, description, impact, urgency, categoryId } = parsed.data

  // Spam-Schutz ohne zusätzlichen Speicher: Anzahl der Tickets der letzten Stunde zählen.
  const recent = await prisma.ticket.count({
    where: { creatorId: user.id, createdAt: { gte: new Date(Date.now() - 60 * 60 * 1000) } },
  })
  if (recent >= MAX_TICKETS_PER_HOUR) {
    return RATE_LIMITED("tickets")
  }

  // Nur existierende Kategorien zulassen; sie bestimmt das zuständige Team.
  const category = await prisma.category.findUnique({
    where: { id: categoryId },
    select: { id: true, teamId: true },
  })
  if (!category) return { error: "Unknown category.", code: "invalid", fieldErrors: { categoryId: ["Unknown category"] } }

  const priority = computePriority(impact, urgency)
  const now = new Date()

  const ticketId = await prisma.$transaction(async (tx) => {
    const assigneeId = await pickAssignee(tx, category.teamId)
    // creatorId kommt immer aus der Session, nie aus dem Formular.
    const ticket = await tx.ticket.create({
      data: {
        title, description, impact, urgency, priority,
        status: "OPEN",
        dueAt: dueAtFor(priority, now),
        categoryId: category.id,
        teamId: category.teamId,
        assigneeId,
        creatorId: user.id,
      },
      select: { id: true },
    })
    if (assigneeId) {
      await tx.assignmentLog.create({
        data: { ticketId: ticket.id, toId: assigneeId, reason: "Automatic assignment by category team", automatic: true },
      })
    }
    await audit(tx, user.id, "ticket.created", "ticket", ticket.id, { priority, impact, urgency, assigneeId })
    return ticket.id
  })

  redirect(`/tickets/${ticketId}`)
}
