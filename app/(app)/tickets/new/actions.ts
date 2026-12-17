"use server"

import { redirect } from "next/navigation"
import { prisma } from "@/lib/prisma"
import { getCurrentUser } from "@/lib/session"
import { audit } from "@/lib/audit"
import { notify } from "@/lib/notify"
import { pickAssignee } from "@/lib/assignment"
import { nextTicketNumber } from "@/lib/ticket-number"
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
  // Eingaben bei jedem Fehler zurückgeben, sonst setzt React das Formular zurück und der Benutzer verliert seinen Text.
  const values = {
    title: String(formData.get("title") ?? ""),
    description: String(formData.get("description") ?? ""),
    categoryId: String(formData.get("categoryId") ?? ""),
    impact: String(formData.get("impact") ?? "MEDIUM"),
    urgency: String(formData.get("urgency") ?? "MEDIUM"),
  }
  if (!parsed.success) return fieldErrorsOf(parsed.error, values)

  const { title, description, impact, urgency, categoryId } = parsed.data

  // Die höchste Auswirkung ("ganze Firma") setzt der Service Desk nach der Sichtung. Sonst könnte jeder Benutzer
  // jedes Ticket auf die höchste Priorität setzen und die Warteschlange verdrängen.
  if (user.role === "USER" && impact === "HIGH") {
    return {
      error: "Company-wide impact is set by the service desk after triage. Please choose a lower impact.",
      code: "invalid",
      fieldErrors: { impact: ["Set by the service desk"] },
      values,
    }
  }

  // Nur existierende Kategorien zulassen; sie bestimmt das zuständige Team.
  const category = await prisma.category.findUnique({
    where: { id: categoryId },
    select: { id: true, teamId: true },
  })
  if (!category) return { error: "Unknown category.", code: "invalid", fieldErrors: { categoryId: ["Unknown category"] }, values }

  const priority = computePriority(impact, urgency)
  const now = new Date()

  let ticketId: string | undefined
  try {
    ticketId = await prisma.$transaction(async (tx) => {
      // Zählen und Anlegen in derselben Transaktion: parallele Anfragen können das Limit nicht gemeinsam umgehen.
      const recent = await tx.ticket.count({
        where: { creatorId: user.id, createdAt: { gte: new Date(now.getTime() - 60 * 60 * 1000) } },
      })
      if (recent >= MAX_TICKETS_PER_HOUR) return undefined

      const creator = await tx.user.findUnique({ where: { id: user.id }, select: { orgId: true } })
      const assigneeId = await pickAssignee(tx, category.teamId)
      // creatorId kommt immer aus der Session, nie aus dem Formular.
      const ticket = await tx.ticket.create({
        data: {
          number: await nextTicketNumber(tx),
          title, description, impact, urgency, priority,
          status: "OPEN",
          dueAt: dueAtFor(priority, now),
          categoryId: category.id,
          teamId: category.teamId,
          orgId: creator?.orgId ?? null,
          assigneeId,
          creatorId: user.id,
          searchText: `${title} ${description}`.toLocaleLowerCase("de-CH"),
        },
        select: { id: true },
      })
      if (assigneeId) {
        await tx.assignmentLog.create({
          data: { ticketId: ticket.id, toId: assigneeId, reason: "Automatic assignment by category team", reasonCode: "OTHER", automatic: true },
        })
        await notify(tx, assigneeId, `New ticket assigned to you: ${title}`, `/tickets/${ticket.id}`)
      }
      await audit(tx, user.id, "ticket.created", "ticket", ticket.id, { priority, impact, urgency, assigneeId })
      return ticket.id
    })
  } catch {
    // Datenbankfehler (z. B. Sperre unter Last): verständliche Meldung statt Fehlerseite, damit nicht doppelt gesendet wird.
    return { error: "The ticket could not be saved. Please check your tickets before trying again.", values }
  }
  if (!ticketId) return { ...RATE_LIMITED("tickets"), values }

  redirect(`/tickets/${ticketId}`)
}
