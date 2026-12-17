import { z } from "zod"
import type { CurrentUser } from "@/lib/session"
import { LEVELS } from "@/lib/sla"

export const STATUSES = ["OPEN", "IN_PROGRESS", "RESOLVED", "CLOSED"] as const
export const PRIORITIES = ["LOW", "MEDIUM", "HIGH", "URGENT"] as const
export type Status = (typeof STATUSES)[number]
export type Priority = (typeof PRIORITIES)[number]

/** Ergebnis einer Server Action für Formulare (useActionState). */
export type FormState = {
  ok?: boolean
  error?: string
  fieldErrors?: Record<string, string[] | undefined>
}

/**
 * Zentrale Zugriffsregel (OWASP A01): USER sehen nur eigene Tickets,
 * AGENT und ADMIN alle. Jede Abfrage auf Tickets muss diese Funktion verwenden.
 */
export function ticketScope(user: Pick<CurrentUser, "id" | "role">) {
  return user.role === "USER" ? { creatorId: user.id } : {}
}

// Begrenzungen gegen Missbrauch (Speicher, Spam)
export const MAX_TICKETS_PER_HOUR = 20
export const MAX_COMMENTS_PER_HOUR = 60

const text = (min: number, max: number) => z.string().trim().min(min).max(max)

export const createTicketSchema = z.object({
  title: text(3, 120),
  description: text(5, 5000),
  impact: z.enum(LEVELS),
  urgency: z.enum(LEVELS),
  // Kategorie ist Pflicht: sie bestimmt das zuständige Team.
  categoryId: z.string().trim().min(1, "Please choose a category").max(64),
})

export const commentSchema = z.object({
  content: text(1, 2000),
})

export const updateTicketSchema = z.object({
  status: z.enum(STATUSES),
  impact: z.enum(LEVELS),
  urgency: z.enum(LEVELS),
  assigneeId: z.string().trim().max(64), // leer = nicht zugewiesen
  reason: z.string().trim().max(300),
})

export function fieldErrorsOf(error: z.ZodError): FormState {
  return { error: "Please check the highlighted fields.", fieldErrors: z.flattenError(error).fieldErrors }
}
