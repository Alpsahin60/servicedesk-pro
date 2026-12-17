import { PRIORITIES, STATUSES } from "@/lib/tickets";

const STATUS_STYLE: Record<string, string> = {
  OPEN: "bg-blue-500/10 text-blue-500 border-blue-500/20",
  IN_PROGRESS: "bg-amber-500/10 text-amber-500 border-amber-500/20",
  RESOLVED: "bg-green-500/10 text-green-500 border-green-500/20",
  CLOSED: "bg-muted text-muted-foreground border-border",
};
const PRIORITY_STYLE: Record<string, string> = {
  LOW: "bg-muted text-muted-foreground border-border",
  MEDIUM: "bg-blue-500/10 text-blue-500 border-blue-500/20",
  HIGH: "bg-orange-500/10 text-orange-500 border-orange-500/20",
  URGENT: "bg-red-500/10 text-red-500 border-red-500/20",
};

export const labelOf = (value: string) => value.charAt(0) + value.slice(1).toLowerCase().replace("_", " ");

const base = "inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold border whitespace-nowrap";

// Text statt nur Farbe: Bedeutung bleibt auch ohne Farbwahrnehmung erkennbar.
export function StatusBadge({ status }: { status: string }) {
  const known = (STATUSES as readonly string[]).includes(status);
  return <span className={`${base} ${known ? STATUS_STYLE[status] : STATUS_STYLE.CLOSED}`}>{labelOf(status)}</span>;
}

export function PriorityBadge({ priority }: { priority: string }) {
  const known = (PRIORITIES as readonly string[]).includes(priority);
  return <span className={`${base} ${known ? PRIORITY_STYLE[priority] : PRIORITY_STYLE.LOW}`}>{labelOf(priority)}</span>;
}
