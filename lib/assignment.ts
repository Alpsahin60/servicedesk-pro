import type { Tx } from "@/lib/audit"

/**
 * Wählt aus dem Team der Kategorie den Mitarbeiter mit den wenigsten aktiven Tickets.
 * Gibt null zurück, wenn kein Team oder niemand im Team ist (Ticket bleibt dann in der Teamwarteschlange).
 */
export async function pickAssignee(tx: Tx, teamId: string | null): Promise<string | null> {
  if (!teamId) return null
  const members = await tx.user.findMany({
    where: { teamId, role: { in: ["AGENT", "ADMIN"] } },
    select: { id: true },
    orderBy: { id: "asc" },
  })
  if (members.length === 0) return null

  const load = await tx.ticket.groupBy({
    by: ["assigneeId"],
    where: { assigneeId: { in: members.map((m) => m.id) }, status: { in: ["OPEN", "IN_PROGRESS"] } },
    _count: { _all: true },
  })
  const counts = new Map(load.map((l) => [l.assigneeId, l._count._all]))
  return members.reduce((best, m) => ((counts.get(m.id) ?? 0) < (counts.get(best.id) ?? 0) ? m : best)).id
}
