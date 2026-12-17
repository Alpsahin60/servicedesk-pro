import type { Tx } from "@/lib/audit"
import { audit } from "@/lib/audit"
import { pickAssignee } from "@/lib/assignment"
import { notify } from "@/lib/notify"
import { computePriority, dueAtFor, type Level } from "@/lib/sla"
import { nextTicketNumber } from "@/lib/ticket-number"

export type NewTicket = {
  creatorId: string
  title: string
  description: string
  impact: Level
  urgency: Level
  categoryId: string
  /** Nur für Beispieldaten: Anfangsstatus und feste Zuweisung (sonst automatisch nach Team). */
  status?: string
  assigneeId?: string | null
  now?: Date
}

/**
 * Legt ein Ticket mit allem an, was dazugehört: Nummer, Priorität aus der Matrix, Frist, Team, Organisation des Erstellers,
 * automatische Zuweisung samt Verlauf, Benachrichtigung und Prüfprotokoll. Die App und die Beispieldaten nutzen dieselbe Funktion,
 * damit beide nie auseinanderlaufen.
 */
export async function createTicketRecord(tx: Tx, input: NewTicket) {
  const category = await tx.category.findUnique({ where: { id: input.categoryId }, select: { id: true, teamId: true } })
  if (!category) throw new Error("Unknown category")
  const creator = await tx.user.findUnique({ where: { id: input.creatorId }, select: { orgId: true } })
  const now = input.now ?? new Date()
  const priority = computePriority(input.impact, input.urgency)
  const fixedAssignee = input.assigneeId !== undefined
  const assigneeId = fixedAssignee ? input.assigneeId : await pickAssignee(tx, category.teamId)

  const ticket = await tx.ticket.create({
    data: {
      number: await nextTicketNumber(tx),
      title: input.title,
      description: input.description,
      searchText: `${input.title} ${input.description}`.toLocaleLowerCase("de-CH"),
      impact: input.impact,
      urgency: input.urgency,
      priority,
      status: input.status ?? "OPEN",
      dueAt: dueAtFor(priority, now),
      categoryId: category.id,
      teamId: category.teamId,
      orgId: creator?.orgId ?? null,
      assigneeId,
      creatorId: input.creatorId,
    },
    select: { id: true },
  })
  if (assigneeId) {
    await tx.assignmentLog.create({
      data: {
        ticketId: ticket.id, toId: assigneeId, reasonCode: "OTHER", automatic: !fixedAssignee,
        reason: fixedAssignee ? "Assigned when the ticket was created" : "Automatic assignment by category team",
      },
    })
    await notify(tx, assigneeId, `New ticket assigned to you: ${input.title}`, `/tickets/${ticket.id}`)
  }
  await audit(tx, input.creatorId, "ticket.created", "ticket", ticket.id, { priority, impact: input.impact, urgency: input.urgency, assigneeId })
  return { id: ticket.id, priority, assigneeId }
}
