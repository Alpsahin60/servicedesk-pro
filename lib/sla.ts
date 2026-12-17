// Reine Fachlogik (ohne Datenbank): Priorität, Fristen und Statusübergänge.

export const LEVELS = ["LOW", "MEDIUM", "HIGH"] as const
export type Level = (typeof LEVELS)[number]
export type PriorityValue = "LOW" | "MEDIUM" | "HIGH" | "URGENT"

// ITIL-Prioritätsmatrix: Zeile = Auswirkung, Spalte = Dringlichkeit.
const MATRIX: Record<Level, Record<Level, PriorityValue>> = {
  HIGH: { HIGH: "URGENT", MEDIUM: "HIGH", LOW: "MEDIUM" },
  MEDIUM: { HIGH: "HIGH", MEDIUM: "MEDIUM", LOW: "LOW" },
  LOW: { HIGH: "MEDIUM", MEDIUM: "LOW", LOW: "LOW" },
}

export const computePriority = (impact: Level, urgency: Level): PriorityValue => MATRIX[impact][urgency]

// Zielzeit bis zur Lösung in Arbeitsstunden pro Priorität.
export const RESOLUTION_HOURS: Record<PriorityValue, number> = { URGENT: 4, HIGH: 8, MEDIUM: 16, LOW: 40 }

// Servicezeiten: Montag bis Freitag, 08:00 bis 17:00 (Serverzeit).
export const BUSINESS_START_HOUR = 8
export const BUSINESS_END_HOUR = 17

const isWorkday = (d: Date) => d.getDay() >= 1 && d.getDay() <= 5

function nextBusinessStart(from: Date): Date {
  const d = new Date(from)
  if (isWorkday(d) && d.getHours() < BUSINESS_START_HOUR) {
    d.setHours(BUSINESS_START_HOUR, 0, 0, 0)
    return d
  }
  if (isWorkday(d) && d.getHours() < BUSINESS_END_HOUR) return d
  do {
    d.setDate(d.getDate() + 1)
  } while (!isWorkday(d))
  d.setHours(BUSINESS_START_HOUR, 0, 0, 0)
  return d
}

/** Addiert Arbeitsstunden und überspringt Nächte und Wochenenden. */
export function addBusinessHours(start: Date, hours: number): Date {
  let current = nextBusinessStart(start)
  let remainingMs = hours * 60 * 60 * 1000
  while (remainingMs > 0) {
    const endOfDay = new Date(current)
    endOfDay.setHours(BUSINESS_END_HOUR, 0, 0, 0)
    const available = endOfDay.getTime() - current.getTime()
    if (remainingMs <= available) return new Date(current.getTime() + remainingMs)
    remainingMs -= available
    current = nextBusinessStart(new Date(endOfDay.getTime() + 1))
  }
  return current
}

export const dueAtFor = (priority: PriorityValue, from: Date) => addBusinessHours(from, RESOLUTION_HOURS[priority])

const DONE_STATUSES = ["RESOLVED", "CLOSED"]
export const isOverdue = (ticket: { dueAt: Date | null; status: string }, now = new Date()) =>
  ticket.dueAt !== null && !DONE_STATUSES.includes(ticket.status) && ticket.dueAt.getTime() < now.getTime()

// Erlaubte Statusübergänge. Gleicher Status bleibt immer erlaubt (keine Änderung).
const TRANSITIONS: Record<string, string[]> = {
  OPEN: ["IN_PROGRESS", "RESOLVED", "CLOSED"],
  IN_PROGRESS: ["OPEN", "RESOLVED", "CLOSED"],
  RESOLVED: ["IN_PROGRESS", "CLOSED"],
  CLOSED: ["OPEN"],
}

export const canTransition = (from: string, to: string) => from === to || (TRANSITIONS[from] ?? []).includes(to)
export const allowedNextStatuses = (from: string) => [from, ...(TRANSITIONS[from] ?? [])]
