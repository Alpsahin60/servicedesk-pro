import Link from "next/link";
import { TicketIcon, CheckCircle2, Clock, Loader, UserX, AlarmClock, Hourglass, PlusCircle, Users } from "lucide-react";
import { prisma } from "@/lib/prisma";
import { requireUser, isStaff } from "@/lib/session";
import { getDashboardStats } from "@/lib/stats";
import { ticketScope } from "@/lib/tickets";
import { formatDateTime } from "@/lib/format";
import { formatTicketNumber } from "@/lib/ticket-number";
import { isOverdue } from "@/lib/sla";
import { PageHeader } from "@/components/PageHeader";
import { PriorityBadge } from "@/components/Badges";

export const metadata = { title: "Dashboard" };

export default async function Home() {
  const user = await requireUser();
  const stats = await getDashboardStats(user);

  // Die nächsten fälligen Tickets: Mitarbeiter sehen ihre zugewiesenen, normale Benutzer ihre eigenen.
  const nextDue = await prisma.ticket.findMany({
    where: {
      ...ticketScope(user),
      ...(isStaff(user) ? { assigneeId: user.id } : {}),
      status: { in: ["OPEN", "IN_PROGRESS"] },
      dueAt: { not: null },
    },
    orderBy: { dueAt: "asc" },
    take: 5,
    select: { id: true, number: true, title: true, priority: true, status: true, dueAt: true },
  });

  const cards = [
    { label: "Total", value: stats.total, icon: TicketIcon, color: "text-link", href: "/tickets" },
    { label: "Open", value: stats.open, icon: Clock, color: "text-brand", href: "/tickets?status=OPEN" },
    { label: "In Progress", value: stats.inProgress, icon: Loader, color: "text-blue-400", href: "/tickets?status=IN_PROGRESS" },
    { label: "Resolved", value: stats.done, icon: CheckCircle2, color: "text-green-400", href: "/tickets?status=RESOLVED" },
    { label: "Overdue", value: stats.overdue, icon: AlarmClock, color: "text-red-400", href: "/tickets?due=overdue" },
    { label: "Due soon", value: stats.dueSoon, icon: Hourglass, color: "text-amber-400", href: "/tickets?due=soon" },
    ...(stats.unassigned !== null
      ? [{ label: "Unassigned", value: stats.unassigned, icon: UserX, color: "text-orange-400", href: "/tickets?unassigned=1" }]
      : []),
  ];

  return (
    <>
      <PageHeader
        title="Dashboard"
        subtitle={`Welcome back, ${user.name || user.email}`}
        actions={
          <Link href="/tickets/new" className="flex items-center gap-2 bg-primary hover:bg-primary/90 text-white px-4 py-2 rounded-xl text-sm font-medium">
            <PlusCircle size={16} aria-hidden="true" /> New ticket
          </Link>
        }
      />

      <section aria-label="Ticket statistics" className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-8">
        {cards.map(({ label, value, icon: Icon, color, href }) => (
          <Link key={label} href={href} className="bg-card border border-border p-5 rounded-2xl shadow-sm relative overflow-hidden group hover:border-primary/40 focus-visible:outline-2 focus-visible:outline-primary transition-colors">
            <div className="absolute top-0 right-0 p-5 opacity-10 group-hover:scale-110 transition-transform hidden sm:block" aria-hidden="true">
              <Icon size={40} />
            </div>
            <h2 className="font-medium text-muted-foreground mb-2 flex items-center gap-2 text-sm">
              <Icon size={16} className={color} aria-hidden="true" /> {label}
            </h2>
            <p className="text-4xl font-bold text-foreground">{value}</p>
          </Link>
        ))}
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <section aria-labelledby="due-heading" className="lg:col-span-2 bg-card border border-border rounded-2xl shadow-sm overflow-hidden">
          <h2 id="due-heading" className="p-6 border-b border-border text-lg font-semibold text-foreground">
            {isStaff(user) ? "My next due tickets" : "My open tickets by due date"}
          </h2>
          {nextDue.length === 0 ? (
            <p className="p-6 text-muted-foreground">Nothing due. <Link href="/tickets" className="text-link hover:underline">Browse all tickets</Link></p>
          ) : (
            <ul className="divide-y divide-border">
              {nextDue.map((t) => (
                <li key={t.id}>
                  <Link href={`/tickets/${t.id}`} className="flex flex-wrap items-center justify-between gap-2 px-6 py-3 hover:bg-muted/30">
                    <span className="min-w-0">
                      <span className="text-xs text-muted-foreground mr-2">{formatTicketNumber(t)}</span>
                      <span className="font-medium text-foreground">{t.title}</span>
                    </span>
                    <span className="flex items-center gap-3 text-sm text-muted-foreground">
                      <PriorityBadge priority={t.priority} />
                      <span className={isOverdue(t) ? "text-red-400 font-semibold" : ""}>
                        {isOverdue(t) && <span className="sr-only">Overdue: </span>}
                        {t.dueAt ? formatDateTime(t.dueAt) : ""}
                      </span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section aria-labelledby="actions-heading" className="bg-card border border-border rounded-2xl shadow-sm overflow-hidden">
          <h2 id="actions-heading" className="p-6 border-b border-border text-lg font-semibold text-foreground">Quick actions</h2>
          <ul className="p-4 space-y-1">
            <li><Link href="/tickets/new" className="flex items-center gap-3 p-3 rounded-xl hover:bg-muted text-foreground"><PlusCircle size={18} className="text-link" aria-hidden="true" /> New ticket</Link></li>
            <li><Link href="/tickets" className="flex items-center gap-3 p-3 rounded-xl hover:bg-muted text-foreground"><TicketIcon size={18} className="text-link" aria-hidden="true" /> All tickets</Link></li>
            {user.role === "ADMIN" && (
              <li><Link href="/admin" className="flex items-center gap-3 p-3 rounded-xl hover:bg-muted text-foreground"><Users size={18} className="text-link" aria-hidden="true" /> Admin center</Link></li>
            )}
          </ul>
        </section>
      </div>
    </>
  );
}
