import { notFound } from "next/navigation";
import { requireUser } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { User, Tag, AlertCircle, MessageSquare, Clock } from "lucide-react";
import { PriorityBadge, StatusBadge } from "@/components/Badges";
import { CommentForm } from "@/components/CommentForm";
import { TicketControls } from "@/components/TicketControls";
import { isStaff } from "@/lib/session";
import { ticketScope } from "@/lib/tickets";
import { publicUserSelect } from "@/lib/selects";
import { isOverdue } from "@/lib/sla";
import { PageHeader } from "@/components/PageHeader";
import { describeAudit } from "@/lib/audit-text";
import { TimeEntryForm } from "@/components/TimeEntryForm";
import { formatMinutes } from "@/lib/time-entries";
import { formatTicketNumber } from "@/lib/ticket-number";
import { formatDateTime } from "@/lib/format";

export const metadata = { title: "Ticket" };

export default async function TicketDetailsPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();

  const { id } = await params;

  // Zugriffskontrolle (OWASP A01): Ein USER darf nur eigene Tickets sehen.
  // Fremde Tickets liefern dieselbe "not found"-Seite wie nicht vorhandene,
  // damit nicht erkennbar ist, ob eine ID existiert.
  const ticket = await prisma.ticket.findFirst({
    where: { id, ...ticketScope(user) },
    include: {
      // Nur Anzeigefelder laden, nie den Passwort-Hash der Benutzer.
      creator: { select: publicUserSelect },
      assignee: { select: publicUserSelect },
      category: true,
      team: { select: { name: true } },
      comments: {
        include: { author: { select: publicUserSelect } },
        orderBy: { createdAt: 'asc' }
      }
    }
  });

  // Fremde und nicht vorhandene Tickets sind nicht zu unterscheiden: beide liefern ein echtes 404.
  if (!ticket) notFound();

  // Zusatzdaten nur für Mitarbeiter und erst nach der Zugriffsprüfung, parallel geladen.
  const staffView = isStaff(user);
  const [staff, activity, assignments, timeEntries] = staffView
    ? await Promise.all([
        prisma.user.findMany({
          where: { role: { in: ["AGENT", "ADMIN"] } },
          select: { id: true, name: true, email: true },
          orderBy: { name: "asc" },
        }),
        prisma.auditLog.findMany({
          where: { entity: "ticket", entityId: ticket.id },
          orderBy: { createdAt: "desc" },
          take: 50,
          select: { id: true, action: true, details: true, createdAt: true, actor: { select: publicUserSelect } },
        }),
        prisma.assignmentLog.findMany({
          where: { ticketId: ticket.id },
          orderBy: { createdAt: "desc" },
          take: 20,
          select: { id: true, reason: true, reasonCode: true, automatic: true, createdAt: true, actor: { select: publicUserSelect } },
        }),
        // Zeiterfassung ist intern: nur Mitarbeiter laden und sehen sie.
        prisma.timeEntry.findMany({
          where: { ticketId: ticket.id },
          orderBy: { createdAt: "desc" },
          take: 100,
          select: { id: true, minutes: true, note: true, billable: true, createdAt: true, user: { select: publicUserSelect } },
        }),
      ])
    : [[], [], [], []];
  // Mitarbeiter, die nicht mehr in der Liste stehen (z. B. herabgestuft), bleiben als aktuelle Zuweisung auswählbar.
  const staffOptions = ticket.assignee && !staff.some((u) => u.id === ticket.assigneeId)
    ? [...staff, { id: ticket.assignee.id, name: ticket.assignee.name, email: ticket.assignee.email }]
    : staff;

  return (
    <>
      <PageHeader
        title={ticket.title}
        subtitle={<>{formatTicketNumber(ticket)} · created {formatDateTime(ticket.createdAt)}</>}
        back={{ href: "/tickets", label: "Back to tickets" }}
      />

      <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
        
        <div className="md:col-span-2 space-y-6">
          {/* Main Content */}
          <div className="bg-card glass-card border border-border p-6 rounded-2xl shadow-sm">
            <h2 className="font-semibold text-lg border-b border-border pb-3 mb-4">Description</h2>
            <div className="text-foreground whitespace-pre-wrap">{ticket.description}</div>
          </div>

          <div className="bg-card glass-card border border-border p-6 rounded-2xl shadow-sm">
            <h2 className="font-semibold text-lg border-b border-border pb-3 mb-4 flex items-center gap-2">
              <MessageSquare size={18} /> Comments
            </h2>
            
            <div className="space-y-4 mb-6">
              {ticket.comments.length === 0 ? (
                <p className="text-muted-foreground italic text-center py-4">No comments yet.</p>
              ) : (
                ticket.comments.map(comment => (
                  <div key={comment.id} className="bg-muted/30 border border-border p-4 rounded-xl">
                    <div className="flex justify-between items-center mb-2">
                      <span className="font-medium text-sm text-foreground">{comment.author.name || comment.author.email}</span>
                      <span className="text-xs text-muted-foreground">{formatDateTime(comment.createdAt)}</span>
                    </div>
                    <p className="text-sm text-foreground whitespace-pre-wrap break-words">{comment.content}</p>
                  </div>
                ))
              )}
            </div>
            
            <CommentForm ticketId={ticket.id} />
          </div>

          {isStaff(user) && (
            <section aria-labelledby="time-heading" className="bg-card glass-card border border-border p-6 rounded-2xl shadow-sm">
              <h2 id="time-heading" className="font-semibold text-lg border-b border-border pb-3 mb-4">
                Time <span className="text-sm font-normal text-muted-foreground">· {formatMinutes(timeEntries.reduce((s, t) => s + t.minutes, 0))} total, {formatMinutes(timeEntries.filter((t) => t.billable).reduce((s, t) => s + t.minutes, 0))} billable</span>
              </h2>
              {timeEntries.length === 0 ? (
                <p className="text-sm text-muted-foreground mb-4">No time booked yet.</p>
              ) : (
                <ul className="mb-4 space-y-1 text-sm">
                  {timeEntries.map((t) => (
                    <li key={t.id} className="text-muted-foreground">
                      <span className="text-foreground font-medium">{formatMinutes(t.minutes)}</span>
                      {t.billable ? "" : " (not billable)"} · {t.note} · {t.user.name || t.user.email}, <time dateTime={t.createdAt.toISOString()} className="text-xs">{formatDateTime(t.createdAt)}</time>
                    </li>
                  ))}
                </ul>
              )}
              <TimeEntryForm ticketId={ticket.id} />
            </section>
          )}

          {isStaff(user) && (
            <section aria-labelledby="activity-heading" className="bg-card glass-card border border-border p-6 rounded-2xl shadow-sm">
              <h2 id="activity-heading" className="font-semibold text-lg border-b border-border pb-3 mb-4">Activity</h2>
              {assignments.length > 0 && (
                <ul className="mb-4 space-y-1 text-sm text-muted-foreground">
                  {assignments.map((a) => (
                    <li key={a.id}>
                      <span className="text-foreground">Assignment ({a.reasonCode.toLowerCase().replace("_", " ")})</span>: {a.reason}{" "}
                      <span className="text-xs">({a.automatic ? "automatic" : a.actor?.name || a.actor?.email}, {formatDateTime(a.createdAt)})</span>
                    </li>
                  ))}
                </ul>
              )}
              <ol className="space-y-1 text-sm">
                {activity.map((e) => (
                  <li key={e.id} className="text-muted-foreground">
                    <time dateTime={e.createdAt.toISOString()} className="text-xs">{formatDateTime(e.createdAt)}</time>{" "}
                    <span className="text-foreground">{e.actor?.name || e.actor?.email || "System"}</span> {describeAudit(e.action, e.details)}
                  </li>
                ))}
              </ol>
            </section>
          )}
        </div>

        {/* Sidebar Info */}
        <div className="space-y-6">
          {isStaff(user) && (
            <div className="bg-card glass-card border border-border p-6 rounded-2xl shadow-sm">
              <TicketControls
                key={ticket.updatedAt.toISOString()}
                ticketId={ticket.id}
                status={ticket.status}
                impact={ticket.impact}
                urgency={ticket.urgency}
                assigneeId={ticket.assigneeId}
                staff={staffOptions}
                version={ticket.updatedAt.toISOString()}
              />
            </div>
          )}
          <div className="bg-card glass-card border border-border p-6 rounded-2xl shadow-sm space-y-4">
            <h2 className="font-semibold text-lg border-b border-border pb-3">Details</h2>
            
            <div className="flex items-center gap-3">
              <div className="w-8 h-8 rounded-full bg-primary/10 flex items-center justify-center text-link">
                 <AlertCircle size={16} />
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Status</p>
                <StatusBadge status={ticket.status} />
              </div>
            </div>

            <div className="flex items-center gap-3">
              <div className="w-8 h-8 rounded-full bg-red-500/10 flex items-center justify-center text-red-500">
                 <AlertCircle size={16} />
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Priority</p>
                <PriorityBadge priority={ticket.priority} />
              </div>
            </div>

            <div className="flex items-center gap-3">
              <div className="w-8 h-8 rounded-full bg-amber-500/10 flex items-center justify-center text-amber-500">
                 <Clock size={16} />
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Due</p>
                <p className="font-medium text-sm text-foreground">
                  {ticket.dueAt ? formatDateTime(ticket.dueAt) : "—"}
                  {isOverdue(ticket) && <span className="ml-2 text-xs font-semibold text-red-500">Overdue</span>}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-3">
              <div className="w-8 h-8 rounded-full bg-blue-500/10 flex items-center justify-center text-blue-500">
                 <Tag size={16} />
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Category</p>
                <p className="font-medium text-sm text-foreground">{ticket.category?.name || 'None'}{ticket.team && <span className="text-muted-foreground"> · {ticket.team.name}</span>}</p>
              </div>
            </div>
          </div>

          <div className="bg-card glass-card border border-border p-6 rounded-2xl shadow-sm space-y-4">
            <h2 className="font-semibold text-lg border-b border-border pb-3">People</h2>
            
            <div className="flex items-center gap-3">
              <div className="w-8 h-8 rounded-full bg-muted flex items-center justify-center text-muted-foreground">
                 <User size={16} />
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Requestor</p>
                <p className="font-medium text-sm text-foreground">{ticket.creator.name || ticket.creator.email}</p>
              </div>
            </div>

            <div className="flex items-center gap-3">
              <div className="w-8 h-8 rounded-full bg-muted flex items-center justify-center text-muted-foreground">
                 <User size={16} />
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Assignee</p>
                <p className="font-medium text-sm text-foreground">{staffView ? (ticket.assignee?.name || ticket.assignee?.email || 'Unassigned') : (ticket.assignee ? (ticket.assignee.name || 'Support team') : 'Unassigned')}</p>
              </div>
            </div>
          </div>
        </div>

      </div>
    </>
  );
}
