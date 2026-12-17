"use server"

import { redirect } from "next/navigation"
import { prisma } from "@/lib/prisma"
import { requireUserForAction } from "@/lib/session"
import { MAX_TICKETS_PER_HOUR, createTicketSchema, fieldErrorsOf, type FormState } from "@/lib/tickets"

export async function createTicket(_prev: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUserForAction()

  const parsed = createTicketSchema.safeParse({
    title: formData.get("title"),
    description: formData.get("description"),
    priority: formData.get("priority"),
    categoryId: formData.get("categoryId") ?? "none",
  })
  if (!parsed.success) return fieldErrorsOf(parsed.error)

  const { title, description, priority, categoryId } = parsed.data

  // Spam-Schutz ohne zusätzlichen Speicher: Anzahl der Tickets der letzten Stunde zählen.
  const recent = await prisma.ticket.count({
    where: { creatorId: user.id, createdAt: { gte: new Date(Date.now() - 60 * 60 * 1000) } },
  })
  if (recent >= MAX_TICKETS_PER_HOUR) {
    return { error: "Too many tickets created recently. Please try again later." }
  }

  // Nur existierende Kategorien zulassen (verhindert Fremdschlüssel-Fehler und Manipulation).
  let validCategoryId: string | null = null
  if (categoryId && categoryId !== "none") {
    const category = await prisma.category.findUnique({ where: { id: categoryId }, select: { id: true } })
    if (!category) return { error: "Unknown category.", fieldErrors: { categoryId: ["Unknown category"] } }
    validCategoryId = category.id
  }

  // creatorId kommt immer aus der Session, nie aus dem Formular.
  const ticket = await prisma.ticket.create({
    data: { title, description, priority, status: "OPEN", categoryId: validCategoryId, creatorId: user.id },
    select: { id: true },
  })

  redirect(`/tickets/${ticket.id}`)
}
