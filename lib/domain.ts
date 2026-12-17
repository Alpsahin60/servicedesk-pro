// Einzige Quelle für die Fachkonstanten. Andere Dateien importieren von hier (oder von den Modulen, die sie weiterreichen).
export const ROLES = ["ADMIN", "AGENT", "USER"] as const
/** Positivliste: nur diese Rollen dürfen alle Tickets sehen und bearbeiten. Jede andere Rolle sieht nichts. */
export const STAFF_ROLES = ["ADMIN", "AGENT"] as const
export const STATUSES = ["OPEN", "IN_PROGRESS", "RESOLVED", "CLOSED"] as const
export const PRIORITIES = ["LOW", "MEDIUM", "HIGH", "URGENT"] as const
export const LEVELS = ["LOW", "MEDIUM", "HIGH"] as const
export const REASON_CODES = ["WRONG_CATEGORY", "EXPERTISE", "WORKLOAD", "OTHER"] as const

export const isStaffRole = (role: string) => (STAFF_ROLES as readonly string[]).includes(role)
