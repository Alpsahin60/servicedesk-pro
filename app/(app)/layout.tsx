import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/session";
import { AppNav } from "@/components/AppNav";

// Gemeinsames Layout aller angemeldeten Seiten: eine Navigation, ein Raster, kein doppelter Kopf pro Seite.
export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  const unread = await prisma.notification.count({ where: { userId: user.id, readAt: null } });

  const items = [
    { href: "/", label: "Dashboard", exact: true },
    { href: "/tickets", label: "Tickets", excludePrefix: "/tickets/new" },
    { href: "/tickets/new", label: "New ticket", exact: true },
    ...(user.role === "ADMIN" ? [{ href: "/admin", label: "Admin" }] : []),
    { href: "/account", label: "Account" },
  ];

  return (
    <div className="min-h-screen bg-background">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:z-30 focus:bg-card focus:text-foreground focus:p-3 focus:m-2 focus:rounded-lg">
        Skip to content
      </a>
      <AppNav items={items} userLabel={user.name || user.email || "Account"} role={user.role} unread={unread} />
      <main id="main" className="max-w-6xl mx-auto px-4 sm:px-8 py-8 animate-in">
        {children}
      </main>
    </div>
  );
}
