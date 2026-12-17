import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/session";
import { AppNav } from "@/components/AppNav";
import { TwoFactorSection } from "@/components/TwoFactorSection";
import { twoFactorRequiredFor } from "@/lib/two-factor";

// Gemeinsames Layout aller angemeldeten Seiten: eine Navigation, ein Raster, kein doppelter Kopf pro Seite.
export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  const [unread, record] = await Promise.all([
    prisma.notification.count({ where: { userId: user.id, readAt: null } }),
    prisma.user.findUnique({ where: { id: user.id }, select: { totpEnabled: true } }),
  ]);
  // Betriebseinstellung REQUIRE_2FA_STAFF=1: Mitarbeiter sehen erst dann etwas anderes, wenn sie den zweiten Faktor eingerichtet haben.
  const mustSetUpTwoFactor = twoFactorRequiredFor(user.role) && !record?.totpEnabled;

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
        {mustSetUpTwoFactor ? (
          <section aria-labelledby="tfa-required" className="max-w-md bg-card border border-border p-8 rounded-2xl">
            <h1 id="tfa-required" className="text-xl font-bold mb-2">Set up two-factor authentication</h1>
            <p className="text-sm text-muted-foreground mb-4">Your role requires a second sign-in step. Please set it up to continue.</p>
            <TwoFactorSection enabled={false} required />
          </section>
        ) : (
          children
        )}
      </main>
    </div>
  );
}
