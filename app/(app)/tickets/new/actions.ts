"use server"

import { redirect } from "next/navigation"
import { prisma } from "@/lib/prisma"
import { getCurrentUser } from "@/lib/session"
import { createTicketRecord } from "@/lib/ticket-create"
import { BAD_REQUEST, MAX_TICKETS_PER_HOUR, RATE_LIMITED, UNAUTHORIZED, createTicketSchema, fieldErrorsOf, isFormData, type FormState } from "@/lib/tickets"

export async function createTicket(_prev: FormState, formData: FormData): Promise<FormState> {
  const user = await getCurrentUser()
  if (!user) return UNAUTHORIZED
  if (!isFormData(formData)) return BAD_REQUEST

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

  const now = new Date()
  let ticketId: string | undefined
  try {
    ticketId = await prisma.$transaction(async (tx) => {
      // Zählen und Anlegen in derselben Transaktion: parallele Anfragen können das Limit nicht gemeinsam umgehen.
      const recent = await tx.ticket.count({
        where: { creatorId: user.id, createdAt: { gte: new Date(now.getTime() - 60 * 60 * 1000) } },
      })
      if (recent >= MAX_TICKETS_PER_HOUR) return undefined
      // creatorId kommt immer aus der Session, nie aus dem Formular.
      const created = await createTicketRecord(tx, { creatorId: user.id, title, description, impact, urgency, categoryId: category.id, now })
      return created.id
    })
  } catch {
    // Datenbankfehler (z. B. Sperre unter Last): verständliche Meldung statt Fehlerseite, damit nicht doppelt gesendet wird.
    return { error: "The ticket could not be saved. Please check your tickets before trying again.", values }
  }
  if (!ticketId) return { ...RATE_LIMITED("tickets"), values }

  redirect(`/tickets/${ticketId}`)
}
