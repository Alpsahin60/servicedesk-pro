import { z } from "zod"
import "@/lib/zod-messages"
import type { CurrentUser } from "@/lib/session"
import { LEVELS, PRIORITIES, REASON_CODES, STATUSES, isStaffRole } from "@/lib/domain"
export { PRIORITIES, REASON_CODES, STATUSES }

export type Status = (typeof STATUSES)[number]
export type Priority = (typeof PRIORITIES)[number]

/** Ergebnis einer Server Action für Formulare (useActionState). */
export type FormState = {
  ok?: boolean
  error?: string
  /** Maschinenlesbarer Grund, damit der Client reagieren kann (statt HTTP 500 durch geworfene Fehler). */
  code?: "unauthorized" | "forbidden" | "invalid" | "not_found" | "rate_limited" | "conflict"
  fieldErrors?: Record<string, string[] | undefined>
  /** Eingegebene Werte (ohne Geheimnisse), damit das Formular nach einem Fehler nichts verliert. */
  values?: Record<string, string>
  /** Einmalig anzuzeigende Daten (Zwei-Faktor-Einrichtung). */
  payload?: { secret?: string; uri?: string; recoveryCodes?: string[] }
}

export const UNAUTHORIZED: FormState = { error: "Please sign in again.", code: "unauthorized" }
export const FORBIDDEN: FormState = { error: "You are not allowed to do this.", code: "forbidden" }
export const NOT_FOUND: FormState = { error: "Ticket not found.", code: "not_found" }
export const RATE_LIMITED = (what: string): FormState => ({ error: `Too many ${what} recently. Please try again later.`, code: "rate_limited" })

/**
 * Zentrale Zugriffsregel (OWASP A01): USER sehen nur eigene Tickets,
 * AGENT und ADMIN alle. Jede Abfrage auf Tickets muss diese Funktion verwenden.
 */
export function ticketScope(user: Pick<CurrentUser, "id" | "role">) {
  if (user.role === "USER") return { creatorId: user.id }
  if (isStaffRole(user.role)) return {}
  return { id: "" } // unbekannte Rolle: nichts sichtbar (Positivliste statt "alles ausser USER")
}

export const BAD_REQUEST: FormState = { error: "The request was not valid.", code: "invalid" }

const idSchema = z.string().min(1).max(40).regex(/^[A-Za-z0-9_-]+$/)
/** IDs kommen aus dem Client (gebundene Argumente) und sind unvertrauenswürdig: nur einfache Texte, nie Objekte als Filter. */
export const parseId = (value: unknown): string | null => {
  const parsed = idSchema.safeParse(value)
  return parsed.success ? parsed.data : null
}
export const isFormData = (value: unknown): value is FormData => typeof FormData !== "undefined" && value instanceof FormData

// Begrenzungen gegen Missbrauch (Speicher, Spam)
export const CONFLICT: FormState = {
  error: "This ticket was changed by someone else in the meantime. Please reload the page and try again.",
  code: "conflict",
}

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
  reasonCode: z.enum(REASON_CODES),
  version: z.string().max(40), // updatedAt, wie es der Benutzer gesehen hat (optimistisches Sperren)
})

export function fieldErrorsOf(error: z.ZodError, values?: Record<string, string>): FormState {
  return { error: "Please check the highlighted fields.", code: "invalid", fieldErrors: z.flattenError(error).fieldErrors, values }
}
