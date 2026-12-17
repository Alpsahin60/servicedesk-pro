import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/session";
import { PageHeader } from "@/components/PageHeader";
import { MarkReadForm } from "@/components/MarkReadForm";
import { formatDateTime } from "@/lib/format";

export const metadata = { title: "Notifications" };

export default async function NotificationsPage() {
  const user = await requireUser();
  const items = await prisma.notification.findMany({
    where: { userId: user.id },
    orderBy: { createdAt: "desc" },
    take: 50,
    select: { id: true, message: true, href: true, readAt: true, createdAt: true },
  });
  const unread = items.filter((n) => !n.readAt).length;

  return (
    <>
      <PageHeader title="Notifications" subtitle={unread ? `${unread} unread` : "You are all caught up"} actions={unread ? <MarkReadForm /> : undefined} />
      <section aria-label="Notifications" className="bg-card border border-border rounded-2xl divide-y divide-border">
        {items.length === 0 && <p className="p-8 text-center text-muted-foreground">No notifications yet.</p>}
        {items.map((n) => (
          <div key={n.id} className="p-4 flex items-start justify-between gap-4">
            <div>
              <p className={n.readAt ? "text-muted-foreground" : "text-foreground font-medium"}>
                {!n.readAt && <span className="sr-only">Unread: </span>}
                {n.href ? <Link href={n.href} className="hover:underline">{n.message}</Link> : n.message}
              </p>
            </div>
            <time dateTime={n.createdAt.toISOString()} className="text-xs text-muted-foreground whitespace-nowrap">{formatDateTime(n.createdAt)}</time>
          </div>
        ))}
      </section>
    </>
  );
}
