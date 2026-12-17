import Link from "next/link";
import { ChevronLeft, ChevronRight, Download, PlusCircle, Search, ArrowUp, ArrowDown } from "lucide-react";
import { prisma } from "@/lib/prisma";
import { requireUser, isStaff } from "@/lib/session";
import { PRIORITIES, STATUSES } from "@/lib/tickets";
import { listTickets, parseTicketQuery, ticketHref, PAGE_SIZE, type TicketQuery } from "@/lib/ticket-query";
import { PriorityBadge, StatusBadge, labelOf } from "@/components/Badges";
import { PageHeader } from "@/components/PageHeader";
import { isOverdue } from "@/lib/sla";
import { formatDate, formatDateTime } from "@/lib/format";
import { formatTicketNumber } from "@/lib/ticket-number";

export const metadata = { title: "Tickets" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

const pill = (active: boolean) =>
  `px-3 py-1.5 rounded-full text-xs font-medium border transition-colors ${
    active ? "bg-primary text-white border-primary" : "border-border text-muted-foreground hover:bg-muted"
  }`;

const select =
  "bg-background border border-border rounded-lg py-1.5 px-2 text-sm text-foreground focus:ring-2 focus:ring-primary/50 outline-none";

function SortHeader({ query, field, label, className = "" }: { query: TicketQuery; field: TicketQuery["sort"]; label: string; className?: string }) {
  const active = query.sort === field;
  const nextDir = active && query.dir === "asc" ? "desc" : "asc";
  return (
    <th scope="col" aria-sort={active ? (query.dir === "asc" ? "ascending" : "descending") : "none"} className={`px-4 py-4 font-medium ${className}`}>
      <Link href={ticketHref(query, { sort: field, dir: nextDir, page: undefined })} className="inline-flex items-center gap-1 hover:text-foreground">
        {label}
        {active && (query.dir === "asc" ? <ArrowUp size={12} aria-hidden="true" /> : <ArrowDown size={12} aria-hidden="true" />)}
      </Link>
    </th>
  );
}

export default async function TicketsPage({ searchParams }: { searchParams: SearchParams }) {
  const user = await requireUser();
  const query = parseTicketQuery(await searchParams);
  const staffView = isStaff(user);
  const [{ tickets, total, page, pageCount }, categories, staff] = await Promise.all([
    listTickets(user, query),
    prisma.category.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }),
    staffView ? prisma.user.findMany({ where: { role: { in: ["AGENT", "ADMIN"] } }, orderBy: { name: "asc" }, select: { id: true, name: true, email: true } }) : Promise.resolve([]),
  ]);
  const filtered = Boolean(query.q || query.status || query.priority || query.mine || query.unassigned || query.due || query.category || query.assignee);
  const rows = tickets.map((t) => ({ ...t, overdue: isOverdue(t), assigneeLabel: t.assignee ? (staffView ? t.assignee.name || t.assignee.email : t.assignee.name || "Support team") : "Unassigned" }));

  return (
    <>
      <PageHeader
        title="Tickets"
        subtitle={`${total} ${total === 1 ? "ticket" : "tickets"}${pageCount > 1 ? ` · page ${page} of ${pageCount}` : ""}`}
        actions={
          <>
            <a href={ticketHref(query, { page: undefined }).replace("/tickets", "/api/tickets/export")} download className="flex items-center gap-2 border border-border hover:bg-muted text-foreground px-4 py-2 rounded-xl transition-colors text-sm">
              <Download size={16} aria-hidden="true" /> Export CSV
            </a>
            {staffView && (
              <a href="/api/time/export" download className="flex items-center gap-2 border border-border hover:bg-muted text-foreground px-4 py-2 rounded-xl transition-colors text-sm">
                <Download size={16} aria-hidden="true" /> Export time
              </a>
            )}
            <Link href="/tickets/new" className="flex items-center gap-2 bg-primary hover:bg-primary/90 text-white px-4 py-2 rounded-xl transition-all shadow-sm text-sm">
              <PlusCircle size={16} aria-hidden="true" /> New ticket
            </Link>
          </>
        }
      />

      <div className="space-y-4">
        <form action="/tickets" method="get" role="search" className="space-y-3">
          <div className="flex gap-2">
            <div className="relative flex-1">
              <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
              <label htmlFor="q" className="sr-only">Search tickets</label>
              <input id="q" name="q" defaultValue={query.q} maxLength={100} placeholder="Search title or description" className="w-full bg-background border border-border rounded-xl py-2.5 pl-9 pr-4 text-sm focus:ring-2 focus:ring-primary/50 focus:border-primary outline-none" />
            </div>
            <button type="submit" className="px-4 py-2 rounded-xl border border-border hover:bg-muted text-sm font-medium">Search</button>
          </div>
          <div className="flex flex-wrap items-center gap-3 text-sm text-muted-foreground">
            <label className="flex items-center gap-2">Priority
              <select name="priority" defaultValue={query.priority ?? ""} className={select}>
                <option value="">Any</option>
                {PRIORITIES.map((p) => <option key={p} value={p}>{labelOf(p)}</option>)}
              </select>
            </label>
            <label className="flex items-center gap-2">Category
              <select name="category" defaultValue={query.category ?? ""} className={select}>
                <option value="">Any</option>
                {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </label>
            {staffView && (
              <label className="flex items-center gap-2">Assignee
                <select name="assignee" defaultValue={query.assignee ?? ""} className={select}>
                  <option value="">Anyone</option>
                  <option value="none">Unassigned</option>
                  {staff.map((u) => <option key={u.id} value={u.id}>{u.name || u.email}</option>)}
                </select>
              </label>
            )}
            {query.status && <input type="hidden" name="status" value={query.status} />}
            {query.mine && <input type="hidden" name="mine" value="1" />}
            {query.unassigned && <input type="hidden" name="unassigned" value="1" />}
            {query.due && <input type="hidden" name="due" value={query.due} />}
            <button type="submit" className="px-3 py-1.5 rounded-lg border border-border hover:bg-muted text-foreground">Apply filters</button>
            {filtered && <Link href="/tickets" className="text-link hover:underline">Clear all</Link>}
          </div>
        </form>

        <nav aria-label="Filter by status" className="flex flex-wrap items-center gap-2">
          <Link href={ticketHref(query, { status: undefined, page: undefined })} className={pill(!query.status)} aria-current={!query.status ? "true" : undefined}>All</Link>
          {STATUSES.map((s) => (
            <Link key={s} href={ticketHref(query, { status: s, page: undefined })} className={pill(query.status === s)} aria-current={query.status === s ? "true" : undefined}>{labelOf(s)}</Link>
          ))}
          <span className="mx-1 text-border" aria-hidden="true">|</span>
          <Link href={ticketHref(query, { due: query.due === "overdue" ? undefined : "overdue", page: undefined })} className={pill(query.due === "overdue")}>Overdue</Link>
          <Link href={ticketHref(query, { due: query.due === "soon" ? undefined : "soon", page: undefined })} className={pill(query.due === "soon")}>Due soon</Link>
          {staffView && <Link href={ticketHref(query, { unassigned: query.unassigned ? undefined : "1", page: undefined })} className={pill(Boolean(query.unassigned))}>Unassigned</Link>}
          {staffView && <Link href={ticketHref(query, { mine: query.mine ? undefined : "1", page: undefined })} className={pill(Boolean(query.mine))}>Assigned to me</Link>}
        </nav>

        {rows.length === 0 ? (
          <div className="bg-card border border-border rounded-2xl px-6 py-12 text-center text-muted-foreground">
            {filtered ? (
              <>No tickets match your filters. <Link href="/tickets" className="text-link hover:underline">Clear filters</Link></>
            ) : (
              <>No tickets yet. <Link href="/tickets/new" className="text-link hover:underline">Create your first ticket</Link></>
            )}
          </div>
        ) : (
          <>
            {/* Handy: Karten statt einer abgeschnittenen Tabelle */}
            <ul className="md:hidden space-y-3" aria-label="Tickets">
              {rows.map((t) => (
                <li key={t.id}>
                  <Link href={`/tickets/${t.id}`} className="block bg-card border border-border rounded-2xl p-4 hover:border-primary/40">
                    <div className="flex items-start justify-between gap-2">
                      <span className="font-medium text-foreground break-words">{t.title}</span>
                      <span className="text-xs text-muted-foreground whitespace-nowrap">{formatTicketNumber(t)}</span>
                    </div>
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      <StatusBadge status={t.status} />
                      <PriorityBadge priority={t.priority} />
                      {t.overdue && <span className="text-xs font-semibold text-red-400">Overdue</span>}
                    </div>
                    <p className="mt-2 text-xs text-muted-foreground">
                      {t.assigneeLabel} · {t.dueAt ? `due ${formatDateTime(t.dueAt)}` : `created ${formatDate(t.createdAt)}`}
                    </p>
                  </Link>
                </li>
              ))}
            </ul>

            <div className="hidden md:block bg-card border border-border rounded-2xl shadow-sm overflow-x-auto" role="region" aria-label="Ticket table" tabIndex={0}>
              <table className="w-full text-sm text-left">
                <caption className="sr-only">Tickets, page {page} of {pageCount}</caption>
                <thead className="bg-muted/50 text-muted-foreground border-b border-border">
                  <tr>
                    <SortHeader query={query} field="number" label="No." />
                    <SortHeader query={query} field="title" label="Title" />
                    <th scope="col" className="px-4 py-4 font-medium">Status</th>
                    <th scope="col" className="px-4 py-4 font-medium">Priority</th>
                    <th scope="col" className="px-4 py-4 font-medium">Assignee</th>
                    <SortHeader query={query} field="due" label="Due" />
                    <SortHeader query={query} field="created" label="Created" className="text-right" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {rows.map((t) => (
                    <tr key={t.id} className="hover:bg-muted/30 transition-colors relative">
                      <td className="px-4 py-4 text-muted-foreground whitespace-nowrap">{formatTicketNumber(t)}</td>
                      <td className="px-4 py-4 font-medium text-foreground max-w-xs truncate">
                        {/* Der ganze Zeilenbereich ist klickbar (Link wird über die Zeile gespannt) */}
                        <Link href={`/tickets/${t.id}`} className="hover:underline hover:text-link after:absolute after:inset-0">{t.title}</Link>
                      </td>
                      <td className="px-4 py-4 whitespace-nowrap">
                        <StatusBadge status={t.status} />
                        {t.overdue && <span className="ml-2 text-xs font-semibold text-red-400">Overdue</span>}
                      </td>
                      <td className="px-4 py-4"><PriorityBadge priority={t.priority} /></td>
                      <td className="px-4 py-4 text-muted-foreground whitespace-nowrap">{t.assigneeLabel}</td>
                      <td className="px-4 py-4 text-muted-foreground whitespace-nowrap">{t.dueAt ? formatDateTime(t.dueAt) : "–"}</td>
                      <td className="px-4 py-4 text-right text-muted-foreground whitespace-nowrap">
                        <time dateTime={t.createdAt.toISOString()}>{formatDate(t.createdAt)}</time>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}

        <div className="flex items-center justify-between text-sm text-muted-foreground">
          <p aria-live="polite">{total} {total === 1 ? "ticket" : "tickets"}{pageCount > 1 && ` · page ${page} of ${pageCount} (${PAGE_SIZE} per page)`}</p>
          {pageCount > 1 && (
            <nav aria-label="Pagination" className="flex gap-2">
              {page > 1 && <Link href={ticketHref(query, { page: String(page - 1) })} rel="prev" className="flex items-center gap-1 px-3 py-1.5 rounded-lg border border-border hover:bg-muted"><ChevronLeft size={14} aria-hidden="true" /> Previous</Link>}
              {page < pageCount && <Link href={ticketHref(query, { page: String(page + 1) })} rel="next" className="flex items-center gap-1 px-3 py-1.5 rounded-lg border border-border hover:bg-muted">Next <ChevronRight size={14} aria-hidden="true" /></Link>}
            </nav>
          )}
        </div>
      </div>
    </>
  );
}
