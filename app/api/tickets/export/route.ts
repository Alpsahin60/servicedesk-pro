import { NextRequest, NextResponse } from "next/server"
import { prisma } from "@/lib/prisma"
import { getCurrentUser } from "@/lib/session"
import { audit } from "@/lib/audit"
import { toCsv } from "@/lib/csv"
import { EXPORT_LIMIT, exportTickets, parseTicketQuery } from "@/lib/ticket-query"

const MAX_EXPORTS_PER_HOUR = 10

// "Zweiter Weg" für die Daten: Export der sichtbaren Tickets als CSV.
// Berechtigung wie in der Liste: USER erhalten nur eigene Tickets, Mitarbeiter alle.
export async function GET(request: NextRequest) {
  const user = await getCurrentUser()
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  // Der Export schreibt einen Protokolleintrag: fremde Seiten sollen ihn nicht auslösen können.
  if (request.headers.get("sec-fetch-site") === "cross-site") {
    return NextResponse.json({ error: "Cross-site requests are not allowed" }, { status: 403 })
  }

  // Begrenzung gegen wiederholte schwere Abfragen und gegen das Fluten des Protokolls.
  const exportsLastHour = await prisma.auditLog.count({
    where: { actorId: user.id, action: "tickets.exported", createdAt: { gte: new Date(Date.now() - 60 * 60 * 1000) } },
  })
  if (exportsLastHour >= MAX_EXPORTS_PER_HOUR) {
    return NextResponse.json({ error: "Too many exports. Please try again later." }, { status: 429 })
  }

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
    // Interne E-Mail-Adressen von Mitarbeitern sehen normale Benutzer nicht.
    { header: "assignee", value: (t) => (user.role === "USER" ? t.assignee?.name : t.assignee?.email) },
    { header: "created_at", value: (t) => t.createdAt },
    { header: "due_at", value: (t) => t.dueAt },
    { header: "resolved_at", value: (t) => t.resolvedAt },
    // Zeiten sind intern: normale Benutzer erhalten diese Spalten leer.
    { header: "minutes_total", value: (t) => (user.role === "USER" ? "" : t.timeEntries.reduce((s, e) => s + e.minutes, 0)) },
    { header: "minutes_billable", value: (t) => (user.role === "USER" ? "" : t.timeEntries.filter((e) => e.billable).reduce((s, e) => s + e.minutes, 0)) },
  ])

  return new NextResponse("\uFEFF" + csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": 'attachment; filename="tickets.csv"',
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      // Mehr Treffer als das Limit: der Export ist unvollständig, das soll nicht unbemerkt bleiben.
      ...(tickets.length >= EXPORT_LIMIT ? { "X-Export-Truncated": "true" } : {}),
    },
  })
}
