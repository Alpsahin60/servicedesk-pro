import { z } from "zod"
import { prisma } from "@/lib/prisma"
import type { CurrentUser } from "@/lib/session"
import { STATUSES, PRIORITIES, ticketScope } from "@/lib/tickets"

export const PAGE_SIZE = 15
/** "Bald fällig" = innerhalb der nächsten 8 Stunden. */
export const DUE_SOON_MS = 8 * 60 * 60 * 1000

// Alle Werte kommen aus der Adresszeile und sind unvertrauenswürdig: ungültige Werte werden verworfen, nicht abgelehnt.
const queryParams = z.object({
  q: z.string().trim().max(100).catch(""),
  status: z.enum(STATUSES).optional().catch(undefined),
  priority: z.enum(PRIORITIES).optional().catch(undefined),
  mine: z.literal("1").optional().catch(undefined), // nur Mitarbeiter: mir zugewiesen
  unassigned: z.literal("1").optional().catch(undefined), // nur Mitarbeiter: offen und niemandem zugewiesen
  due: z.enum(["overdue", "soon"]).optional().catch(undefined),
  category: z.string().trim().max(64).optional().catch(undefined),
  assignee: z.string().trim().max(64).optional().catch(undefined), // nur Mitarbeiter
  sort: z.enum(["created", "due", "title", "number"]).catch("created"),
  dir: z.enum(["asc", "desc"]).catch("desc"),
  page: z.coerce.number().int().min(1).max(10_000).catch(1),
})

export type TicketQuery = z.infer<typeof queryParams>

export function parseTicketQuery(raw: Record<string, string | string[] | undefined>): TicketQuery {
  const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)
  return queryParams.parse({
    q: first(raw.q) ?? "",
    status: first(raw.status),
    priority: first(raw.priority),
    mine: first(raw.mine),
    unassigned: first(raw.unassigned),
    due: first(raw.due),
    category: first(raw.category),
    assignee: first(raw.assignee),
    sort: first(raw.sort) ?? "created",
    dir: first(raw.dir) ?? "desc",
    page: first(raw.page) ?? 1,
  })
}

/** Gemeinsame Filter für Liste und Export. Die Zugriffsregel steht zuerst und gilt immer. */
export function ticketWhere(user: CurrentUser, query: TicketQuery) {
  return {
    AND: [
      ticketScope(user), // Zugriffsregel zuerst und unabhängig von allen Filtern
      query.q
        ? {
            OR: [
              // searchText ist kleingeschrieben (de-CH): findet auch Umlaute unabhängig von der Schreibweise.
              { searchText: { contains: query.q.toLocaleLowerCase("de-CH") } },
              { title: { contains: query.q } },
              { description: { contains: query.q } },
            ],
          }
        : {},
      query.status ? { status: query.status } : {},
      query.priority ? { priority: query.priority } : {},
      query.category ? { categoryId: query.category } : {},
      query.assignee && user.role !== "USER" ? { assigneeId: query.assignee === "none" ? null : query.assignee } : {},
      query.mine && user.role !== "USER" ? { assigneeId: user.id } : {},
      query.unassigned && user.role !== "USER" ? { assigneeId: null, status: { in: ["OPEN", "IN_PROGRESS"] } } : {},
      query.due === "overdue" ? { dueAt: { lt: new Date() }, status: { in: ["OPEN", "IN_PROGRESS"] } } : {},
      query.due === "soon" ? { dueAt: { gte: new Date(), lt: new Date(Date.now() + DUE_SOON_MS) }, status: { in: ["OPEN", "IN_PROGRESS"] } } : {},
    ],
  }
}

const SORT_FIELD = { created: "createdAt", due: "dueAt", title: "title", number: "number" } as const

/** Sortierung mit stabilem Zweitschlüssel, damit die Seitenaufteilung keine Zeilen doppelt oder gar nicht zeigt. */
function orderBy(query: TicketQuery) {
  return [{ [SORT_FIELD[query.sort]]: query.dir }, { id: "desc" as const }]
}

export async function listTickets(user: CurrentUser, query: TicketQuery) {
  const where = ticketWhere(user, query)

  const total = await prisma.ticket.count({ where })
  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE))
  const page = Math.min(query.page, pageCount)

  const tickets = await prisma.ticket.findMany({
    where,
    orderBy: orderBy(query),
    skip: (page - 1) * PAGE_SIZE,
    take: PAGE_SIZE,
    select: {
      id: true,
      number: true,
      title: true,
      status: true,
      priority: true,
      createdAt: true,
      dueAt: true,
      category: { select: { name: true } },
      assignee: { select: { name: true, email: true } },
    },
  })

  return { tickets, total, page, pageCount }
}

/** Baut eine Adresse mit den aktuellen Filtern, ersetzt aber einzelne Werte (für Links). */
export function ticketHref(query: TicketQuery, override: Partial<Record<keyof TicketQuery, string | undefined>>) {
  const merged: Record<string, string | undefined> = {
    q: query.q || undefined,
    status: query.status,
    priority: query.priority,
    mine: query.mine,
    category: query.category,
    assignee: query.assignee,
    sort: query.sort === "created" ? undefined : query.sort,
    dir: query.dir === "desc" ? undefined : query.dir,
    unassigned: query.unassigned,
    due: query.due,
    page: query.page > 1 ? String(query.page) : undefined,
    ...override,
  }
  const params = new URLSearchParams()
  for (const [k, v] of Object.entries(merged)) if (v) params.set(k, v)
  const qs = params.toString()
  return qs ? `/tickets?${qs}` : "/tickets"
}

export const EXPORT_LIMIT = 5000

/** Alle Treffer (ohne Seitenaufteilung, begrenzt) für den CSV-Export. */
export async function exportTickets(user: CurrentUser, query: TicketQuery) {
  return prisma.ticket.findMany({
    where: ticketWhere(user, query),
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: EXPORT_LIMIT,
    select: {
      id: true, title: true, status: true, priority: true, impact: true, urgency: true,
      createdAt: true, dueAt: true, resolvedAt: true,
      category: { select: { name: true } },
      team: { select: { name: true } },
      creator: { select: { email: true } },
      assignee: { select: { name: true, email: true } },
      timeEntries: { select: { minutes: true, billable: true } },
    },
  })
}
