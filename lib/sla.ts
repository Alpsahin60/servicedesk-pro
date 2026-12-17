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

// Servicezeiten: Montag bis Freitag, 08:00 bis 17:00 in Schweizer Ortszeit.
// Die Zeitzone ist fest, damit das Ergebnis nicht vom Standort des Servers abhängt (UTC-Hosts, Docker, Cloud).
export const TIMEZONE = "Europe/Zurich"
export const BUSINESS_START_HOUR = 8
export const BUSINESS_END_HOUR = 17

const partsFormat = new Intl.DateTimeFormat("en-GB", {
  timeZone: TIMEZONE,
  hourCycle: "h23",
  year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric",
})

type Wall = { y: number; m: number; d: number; h: number; min: number }

/** Wanduhrzeit in Schweizer Zeit für einen Zeitpunkt. */
function wallOf(date: Date): Wall {
  const get = (type: string) => Number(partsFormat.formatToParts(date).find((p) => p.type === type)!.value)
  return { y: get("year"), m: get("month"), d: get("day"), h: get("hour"), min: get("minute") }
}

/** Zeitpunkt für eine Wanduhrzeit in Schweizer Zeit (berücksichtigt Sommerzeit). */
function instantOf({ y, m, d, h, min }: Wall): Date {
  const asUtc = Date.UTC(y, m - 1, d, h, min)
  // Zweimal verfeinern: der Versatz hängt vom Zeitpunkt selbst ab (Sommerzeitwechsel).
  let guess = asUtc
  for (let i = 0; i < 2; i++) {
    const w = wallOf(new Date(guess))
    guess += asUtc - Date.UTC(w.y, w.m - 1, w.d, w.h, w.min)
  }
  return new Date(guess)
}

// Wochentag eines Kalendertags (unabhängig von der Zeitzone): 0 = Sonntag.
const weekdayOf = (y: number, m: number, d: number) => new Date(Date.UTC(y, m - 1, d)).getUTCDay()
const isWorkday = (y: number, m: number, d: number) => {
  const wd = weekdayOf(y, m, d)
  return wd >= 1 && wd <= 5
}
const nextDay = ({ y, m, d }: Wall): Wall => {
  const n = new Date(Date.UTC(y, m - 1, d + 1))
  return { y: n.getUTCFullYear(), m: n.getUTCMonth() + 1, d: n.getUTCDate(), h: 0, min: 0 }
}

function nextBusinessStart(from: Date): Date {
  const w = wallOf(from)
  const minutes = w.h * 60 + w.min
  if (isWorkday(w.y, w.m, w.d)) {
    if (minutes < BUSINESS_START_HOUR * 60) return instantOf({ ...w, h: BUSINESS_START_HOUR, min: 0 })
    if (minutes < BUSINESS_END_HOUR * 60) return from
  }
  let day = nextDay(w)
  while (!isWorkday(day.y, day.m, day.d)) day = nextDay(day)
  return instantOf({ ...day, h: BUSINESS_START_HOUR, min: 0 })
}

/** Addiert Arbeitsstunden und überspringt Nächte und Wochenenden (Schweizer Ortszeit). */
export function addBusinessHours(start: Date, hours: number): Date {
  let current = nextBusinessStart(start)
  let remainingMs = hours * 60 * 60 * 1000
  while (remainingMs > 0) {
    const w = wallOf(current)
    const endOfDay = instantOf({ ...w, h: BUSINESS_END_HOUR, min: 0 })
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
