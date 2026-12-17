import { NextRequest, NextResponse } from "next/server"
import { prisma } from "@/lib/prisma"
import { audit } from "@/lib/audit"
import { getCurrentUser, isStaff } from "@/lib/session"
import { toCsv } from "@/lib/csv"
import { formatTicketNumber } from "@/lib/ticket-number"

const LIMIT = 10_000
const MAX_EXPORTS_PER_HOUR = 10

// Zeiten als CSV (z. B. für die Abrechnung in einem anderen Programm). Nur für Mitarbeiter.
export async function GET(request: NextRequest) {
  const user = await getCurrentUser()
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  if (!isStaff(user)) return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  if (request.headers.get("sec-fetch-site") === "cross-site") {
    return NextResponse.json({ error: "Cross-site requests are not allowed" }, { status: 403 })
  }
  const recent = await prisma.auditLog.count({
    where: { actorId: user.id, action: "time.exported", createdAt: { gte: new Date(Date.now() - 60 * 60 * 1000) } },
  })
  if (recent >= MAX_EXPORTS_PER_HOUR) return NextResponse.json({ error: "Too many exports. Please try again later." }, { status: 429 })

  // Optionaler Monatsfilter ?month=2026-12 (streng geprüft, sonst ignoriert)
  const month = request.nextUrl.searchParams.get("month")
  const range = month && /^\d{4}-(0[1-9]|1[0-2])$/.test(month)
    ? { gte: new Date(`${month}-01T00:00:00Z`), lt: new Date(new Date(`${month}-01T00:00:00Z`).setUTCMonth(new Date(`${month}-01T00:00:00Z`).getUTCMonth() + 1)) }
    : undefined

  const entries = await prisma.timeEntry.findMany({
    where: range ? { createdAt: range } : {},
    orderBy: { createdAt: "asc" },
    take: LIMIT,
    select: {
      minutes: true, note: true, billable: true, createdAt: true,
      user: { select: { email: true } },
      ticket: { select: { id: true, number: true, title: true, org: { select: { name: true } } } },
    },
  })
  await audit(prisma, user.id, "time.exported", "time", "*", { count: entries.length })

  const csv = toCsv(entries, [
    { header: "date", value: (e) => e.createdAt },
    { header: "ticket", value: (e) => formatTicketNumber(e.ticket) },
    { header: "ticket_title", value: (e) => e.ticket.title },
    { header: "organization", value: (e) => e.ticket.org?.name },
    { header: "staff", value: (e) => e.user.email },
    { header: "minutes", value: (e) => e.minutes },
    { header: "billable", value: (e) => (e.billable ? "yes" : "no") },
    { header: "note", value: (e) => e.note },
  ])
  return new NextResponse("\uFEFF" + csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": 'attachment; filename="time-entries.csv"',
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      ...(entries.length >= LIMIT ? { "X-Export-Truncated": "true" } : {}),
    },
  })
}
