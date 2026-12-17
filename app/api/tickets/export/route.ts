import { NextRequest, NextResponse } from "next/server"
import { prisma } from "@/lib/prisma"
import { getCurrentUser } from "@/lib/session"
import { audit } from "@/lib/audit"
import { toCsv } from "@/lib/csv"
import { exportTickets, parseTicketQuery } from "@/lib/ticket-query"

// "Zweiter Weg" für die Daten: Export der sichtbaren Tickets als CSV.
// Berechtigung wie in der Liste: USER erhalten nur eigene Tickets, Mitarbeiter alle.
export async function GET(request: NextRequest) {
  const user = await getCurrentUser()
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const query = parseTicketQuery(Object.fromEntries(request.nextUrl.searchParams))
  const tickets = await exportTickets(user, query)

  await audit(prisma, user.id, "tickets.exported", "ticket", "*", { count: tickets.length })

  const csv = toCsv(tickets, [
    { header: "id", value: (t) => t.id },
    { header: "title", value: (t) => t.title },
    { header: "status", value: (t) => t.status },
    { header: "priority", value: (t) => t.priority },
    { header: "impact", value: (t) => t.impact },
    { header: "urgency", value: (t) => t.urgency },
    { header: "category", value: (t) => t.category?.name },
    { header: "team", value: (t) => t.team?.name },
    { header: "creator", value: (t) => t.creator.email },
    { header: "assignee", value: (t) => t.assignee?.email },
    { header: "created_at", value: (t) => t.createdAt },
    { header: "due_at", value: (t) => t.dueAt },
    { header: "resolved_at", value: (t) => t.resolvedAt },
  ])

  return new NextResponse("\uFEFF" + csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": 'attachment; filename="tickets.csv"',
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  })
}
