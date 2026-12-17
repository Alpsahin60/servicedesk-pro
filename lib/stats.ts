import { prisma } from "@/lib/prisma"
import { isStaff, type CurrentUser } from "@/lib/session"
import { ticketScope } from "@/lib/tickets"
import { DUE_SOON_MS } from "@/lib/ticket-query"

export type DashboardStats = {
  total: number
  open: number
  inProgress: number
  done: number // RESOLVED + CLOSED
  unassigned: number | null // nur für Mitarbeiter sichtbar
  overdue: number
  dueSoon: number
}

/** Kennzahlen im Rahmen der Rechte des Benutzers (USER sehen nur ihre eigenen Tickets). */
export async function getDashboardStats(user: CurrentUser): Promise<DashboardStats> {
  const scope = ticketScope(user)
  const now = new Date()
  const active = { status: { in: ["OPEN", "IN_PROGRESS"] } }
  const [byStatus, unassigned, overdue, dueSoon] = await Promise.all([
    prisma.ticket.groupBy({ by: ["status"], where: scope, _count: { _all: true } }),
    isStaff(user)
      ? prisma.ticket.count({ where: { assigneeId: null, status: { in: ["OPEN", "IN_PROGRESS"] } } })
      : Promise.resolve(null),
    prisma.ticket.count({ where: { ...scope, ...active, dueAt: { lt: now } } }),
    prisma.ticket.count({ where: { ...scope, ...active, dueAt: { gte: now, lt: new Date(now.getTime() + DUE_SOON_MS) } } }),
  ])
  const count = (...statuses: string[]) =>
    byStatus.filter((r) => statuses.includes(r.status)).reduce((sum, r) => sum + r._count._all, 0)

  return {
    total: byStatus.reduce((sum, r) => sum + r._count._all, 0),
    open: count("OPEN"),
    inProgress: count("IN_PROGRESS"),
    done: count("RESOLVED", "CLOSED"),
    unassigned,
    overdue,
    dueSoon,
  }
}
