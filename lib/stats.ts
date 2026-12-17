import { prisma } from "@/lib/prisma"
import { isStaff, type CurrentUser } from "@/lib/session"
import { ticketScope } from "@/lib/tickets"

export type DashboardStats = {
  total: number
  open: number
  inProgress: number
  done: number // RESOLVED + CLOSED
  unassigned: number | null // nur für Mitarbeiter sichtbar
}

/** Kennzahlen im Rahmen der Rechte des Benutzers (USER sehen nur ihre eigenen Tickets). */
export async function getDashboardStats(user: CurrentUser): Promise<DashboardStats> {
  const scope = ticketScope(user)
  const [byStatus, unassigned] = await Promise.all([
    prisma.ticket.groupBy({ by: ["status"], where: scope, _count: { _all: true } }),
    isStaff(user)
      ? prisma.ticket.count({ where: { assigneeId: null, status: { in: ["OPEN", "IN_PROGRESS"] } } })
      : Promise.resolve(null),
  ])
  const count = (...statuses: string[]) =>
    byStatus.filter((r) => statuses.includes(r.status)).reduce((sum, r) => sum + r._count._all, 0)

  return {
    total: byStatus.reduce((sum, r) => sum + r._count._all, 0),
    open: count("OPEN"),
    inProgress: count("IN_PROGRESS"),
    done: count("RESOLVED", "CLOSED"),
    unassigned,
  }
}
