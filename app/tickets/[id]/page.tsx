import { requireUser } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import Link from "next/link";
import { ArrowLeft, User, Tag, AlertCircle, MessageSquare, Clock } from "lucide-react";
import { PriorityBadge, StatusBadge } from "@/components/Badges";
import { CommentForm } from "@/components/CommentForm";
import { TicketControls } from "@/components/TicketControls";
import { isStaff } from "@/lib/session";
import { ticketScope } from "@/lib/tickets";
import { publicUserSelect } from "@/lib/selects";
import { isOverdue } from "@/lib/sla";
import { formatDateTime } from "@/lib/format";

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

  if (!ticket) {
    return (
      <div className="min-h-screen p-8 bg-background flex flex-col items-center justify-center">
        <h1 className="text-2xl font-bold text-foreground mb-4">Ticket not found</h1>
        <Link href="/tickets" className="text-primary hover:underline">Return to tickets</Link>
      </div>
    );
  }

  // Zusatzdaten nur für Mitarbeiter und erst nach der Zugriffsprüfung, parallel geladen.
  const staffView = isStaff(user);
  const [staff, activity, assignments] = staffView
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
          select: { id: true, action: true, createdAt: true, actor: { select: publicUserSelect } },
        }),
        prisma.assignmentLog.findMany({
          where: { ticketId: ticket.id },
          orderBy: { createdAt: "desc" },
          take: 20,
          select: { id: true, reason: true, reasonCode: true, automatic: true, createdAt: true, actor: { select: publicUserSelect } },
        }),
      ])
    : [[], [], []];
  // Mitarbeiter, die nicht mehr in der Liste stehen (z. B. herabgestuft), bleiben als aktuelle Zuweisung auswählbar.
  const staffOptions = ticket.assignee && !staff.some((u) => u.id === ticket.assigneeId)
    ? [...staff, { id: ticket.assignee.id, name: ticket.assignee.name, email: ticket.assignee.email }]
    : staff;

  return (
    <div className="min-h-screen p-4 sm:p-8 bg-background">
      <header className="flex items-center gap-4 mb-8 pb-4 border-b border-border">
        <Link href="/tickets" aria-label="Back to tickets" className="text-muted-foreground hover:text-foreground transition-colors">
          <ArrowLeft size={20} />
        </Link>
        <div>
          <h1 className="text-2xl font-bold text-foreground">{ticket.title}</h1>
          <p className="text-sm text-muted-foreground mt-1">Ticket #{ticket.id.slice(0,8)}</p>
        </div>
      </header>

      <main className="max-w-6xl mx-auto animate-in grid grid-cols-1 md:grid-cols-3 gap-8">
        
        <div className="md:col-span-2 space-y-6">
          {/* Main Content */}
          <div className="bg-card glass-card border border-border p-6 rounded-2xl shadow-sm">
            <h3 className="font-semibold text-lg border-b border-border pb-3 mb-4">Description</h3>
            <div className="text-foreground whitespace-pre-wrap">{ticket.description}</div>
          </div>

          <div className="bg-card glass-card border border-border p-6 rounded-2xl shadow-sm">
            <h3 className="font-semibold text-lg border-b border-border pb-3 mb-4 flex items-center gap-2">
              <MessageSquare size={18} /> Comments
            </h3>
            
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
            <section aria-labelledby="activity-heading" className="bg-card glass-card border border-border p-6 rounded-2xl shadow-sm">
              <h3 id="activity-heading" className="font-semibold text-lg border-b border-border pb-3 mb-4">Activity</h3>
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
                    <span className="text-foreground">{e.action}</span> by {e.actor?.name || e.actor?.email || "system"}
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
            <h3 className="font-semibold text-lg border-b border-border pb-3">Details</h3>
            
            <div className="flex items-center gap-3">
              <div className="w-8 h-8 rounded-full bg-primary/10 flex items-center justify-center text-primary">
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
            <h3 className="font-semibold text-lg border-b border-border pb-3">People</h3>
            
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

      </main>
    </div>
  );
}
