import Link from "next/link";
import { ArrowLeft, ChevronLeft, ChevronRight, Download, PlusCircle, Search } from "lucide-react";
import { requireUser, isStaff } from "@/lib/session";
import { STATUSES } from "@/lib/tickets";
import { listTickets, parseTicketQuery, ticketHref, PAGE_SIZE } from "@/lib/ticket-query";
import { PriorityBadge, StatusBadge, labelOf } from "@/components/Badges";
import { isOverdue } from "@/lib/sla";
import { formatDate } from "@/lib/format";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default async function TicketsPage({ searchParams }: { searchParams: SearchParams }) {
  const user = await requireUser();
  const query = parseTicketQuery(await searchParams);
  const { tickets, total, page, pageCount } = await listTickets(user, query);
  const filtered = Boolean(query.q || query.status || query.priority || query.mine || query.unassigned || query.due);
  const pill = (active: boolean) =>
    `px-3 py-1.5 rounded-full text-xs font-medium border transition-colors ${
      active ? "bg-primary text-white border-primary" : "border-border text-muted-foreground hover:bg-muted"
    }`;

  return (
    <div className="min-h-screen p-4 sm:p-8 bg-background">
      <header className="flex justify-between items-center mb-6 pb-4 border-b border-border gap-4">
        <div className="flex items-center gap-4">
          <Link href="/" aria-label="Back to dashboard" className="text-muted-foreground hover:text-foreground transition-colors">
            <ArrowLeft size={20} />
          </Link>
          <h1 className="text-2xl font-bold text-foreground">Tickets</h1>
        </div>
        <div className="flex items-center gap-2">
        <a
          href={ticketHref(query, { page: undefined }).replace("/tickets", "/api/tickets/export")}
          download
          className="flex items-center gap-2 border border-border hover:bg-muted text-foreground px-4 py-2 rounded-xl transition-colors text-sm"
        >
          <Download size={16} aria-hidden="true" />
          <span>Export CSV</span>
        </a>
        <Link
          href="/tickets/new"
          className="flex items-center gap-2 bg-primary hover:bg-primary/90 text-white px-4 py-2 rounded-xl transition-all shadow-sm"
        >
          <PlusCircle size={18} aria-hidden="true" />
          <span>New Ticket</span>
        </Link>
        </div>
      </header>

      <main className="max-w-6xl mx-auto animate-in space-y-4">
        <form action="/tickets" method="get" role="search" className="flex gap-2">
          <div className="relative flex-1">
            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <label htmlFor="q" className="sr-only">Search tickets</label>
            <input
              id="q" name="q" defaultValue={query.q} maxLength={100} placeholder="Search title or description"
              className="w-full bg-background border border-border rounded-xl py-2.5 pl-9 pr-4 text-sm focus:ring-2 focus:ring-primary/50 focus:border-primary outline-none"
            />
          </div>
          {query.status && <input type="hidden" name="status" value={query.status} />}
          {query.priority && <input type="hidden" name="priority" value={query.priority} />}
          {query.mine && <input type="hidden" name="mine" value="1" />}
          {query.unassigned && <input type="hidden" name="unassigned" value="1" />}
          {query.due && <input type="hidden" name="due" value={query.due} />}
          <button type="submit" className="px-4 py-2 rounded-xl border border-border hover:bg-muted text-sm font-medium">Search</button>
        </form>

        <nav aria-label="Filter by status" className="flex flex-wrap items-center gap-2">
          <Link href={ticketHref(query, { status: undefined, page: undefined })} className={pill(!query.status)} aria-current={!query.status ? "true" : undefined}>All</Link>
          {STATUSES.map((s) => (
            <Link key={s} href={ticketHref(query, { status: s, page: undefined })} className={pill(query.status === s)} aria-current={query.status === s ? "true" : undefined}>
              {labelOf(s)}
            </Link>
          ))}
          <Link href={ticketHref(query, { due: query.due === "overdue" ? undefined : "overdue", page: undefined })} className={`${pill(query.due === "overdue")} ml-auto`}>
            Overdue
          </Link>
          <Link href={ticketHref(query, { due: query.due === "soon" ? undefined : "soon", page: undefined })} className={pill(query.due === "soon")}>
            Due soon
          </Link>
          {isStaff(user) && (
            <Link href={ticketHref(query, { unassigned: query.unassigned ? undefined : "1", page: undefined })} className={pill(Boolean(query.unassigned))}>
              Unassigned
            </Link>
          )}
          {isStaff(user) && (
            <Link href={ticketHref(query, { mine: query.mine ? undefined : "1", page: undefined })} className={pill(Boolean(query.mine))}>
              Assigned to me
            </Link>
          )}
        </nav>

        <div className="bg-card border border-border rounded-2xl shadow-sm overflow-x-auto">
          <table className="w-full text-sm text-left min-w-[640px]">
            <caption className="sr-only">Tickets, page {page} of {pageCount}</caption>
            <thead className="bg-muted/50 text-muted-foreground border-b border-border">
              <tr>
                <th scope="col" className="px-6 py-4 font-medium">Title</th>
                <th scope="col" className="px-6 py-4 font-medium">Status</th>
                <th scope="col" className="px-6 py-4 font-medium">Priority</th>
                <th scope="col" className="px-6 py-4 font-medium">Category</th>
                <th scope="col" className="px-6 py-4 font-medium text-right">Created</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {tickets.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-6 py-12 text-center text-muted-foreground">
                    {filtered ? (
                      <>No tickets match your filters. <Link href="/tickets" className="text-primary hover:underline">Clear filters</Link></>
                    ) : (
                      <>No tickets yet. <Link href="/tickets/new" className="text-primary hover:underline">Create your first ticket</Link></>
                    )}
                  </td>
                </tr>
              ) : (
                tickets.map((ticket) => (
                  <tr key={ticket.id} className="hover:bg-muted/30 transition-colors">
                    <td className="px-6 py-4 font-medium text-foreground max-w-xs truncate">
                      <Link href={`/tickets/${ticket.id}`} className="hover:underline hover:text-primary">{ticket.title}</Link>
                    </td>
                    <td className="px-6 py-4">
                      <StatusBadge status={ticket.status} />
                      {isOverdue(ticket) && <span className="ml-2 text-xs font-semibold text-red-500">Overdue</span>}
                    </td>
                    <td className="px-6 py-4"><PriorityBadge priority={ticket.priority} /></td>
                    <td className="px-6 py-4 text-muted-foreground">{ticket.category?.name || "-"}</td>
                    <td className="px-6 py-4 text-right text-muted-foreground">
                      <time dateTime={ticket.createdAt.toISOString()}>{formatDate(ticket.createdAt)}</time>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="flex items-center justify-between text-sm text-muted-foreground">
          <p aria-live="polite">{total} {total === 1 ? "ticket" : "tickets"}{pageCount > 1 && ` · page ${page} of ${pageCount} (${PAGE_SIZE} per page)`}</p>
          {pageCount > 1 && (
            <nav aria-label="Pagination" className="flex gap-2">
              {page > 1 ? (
                <Link href={ticketHref(query, { page: String(page - 1) })} rel="prev" className="flex items-center gap-1 px-3 py-1.5 rounded-lg border border-border hover:bg-muted"><ChevronLeft size={14} aria-hidden="true" /> Previous</Link>
              ) : null}
              {page < pageCount ? (
                <Link href={ticketHref(query, { page: String(page + 1) })} rel="next" className="flex items-center gap-1 px-3 py-1.5 rounded-lg border border-border hover:bg-muted">Next <ChevronRight size={14} aria-hidden="true" /></Link>
              ) : null}
            </nav>
          )}
        </div>
      </main>
    </div>
  );
}
