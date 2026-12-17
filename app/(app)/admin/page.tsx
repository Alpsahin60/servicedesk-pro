import { redirect } from "next/navigation";
import { Users, Tag, ScrollText } from "lucide-react";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/session";
import { auditThrottled } from "@/lib/audit";
import { publicUserSelect } from "@/lib/selects";
import { describeAudit } from "@/lib/audit-text";
import { formatDate, formatDateTime } from "@/lib/format";
import { CreateUserForm, UserRoleForm } from "@/components/AdminForms";
import { PageHeader } from "@/components/PageHeader";

export const metadata = { title: "Admin" };

export default async function AdminDashboard() {
  const user = await requireUser();

  if (user.role !== "ADMIN") {
    await auditThrottled(prisma, user.id, "access.denied", "admin", "page"); // höchstens ein Eintrag pro Minute
    redirect("/");
  }

  // Nie den Passwort-Hash laden: nur die Felder, die angezeigt werden.
  const [users, teams, categories, auditEntries] = await Promise.all([
    prisma.user.findMany({
      orderBy: { createdAt: "desc" },
      select: { ...publicUserSelect, teamId: true, createdAt: true },
    }),
    prisma.team.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }),
    prisma.category.findMany({ orderBy: { name: "asc" }, include: { team: { select: { name: true } } } }),
    prisma.auditLog.findMany({
      orderBy: { createdAt: "desc" },
      take: 20,
      select: { id: true, action: true, details: true, createdAt: true, actor: { select: { name: true, email: true } } },
    }),
  ]);

  const roleBadge = (role: string) =>
    `inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold border ${
      role === "ADMIN" ? "bg-brand/10 text-link border-brand/30" : role === "AGENT" ? "bg-primary/10 text-link border-primary/20" : "bg-muted text-muted-foreground border-border"
    }`;

  return (
    <>
      <PageHeader title="Admin center" subtitle="Users, teams, categories and the audit log" back={{ href: "/", label: "Back to dashboard" }} />
      <div className="space-y-8">
        <section aria-labelledby="users-heading" className="bg-card glass-card border border-border rounded-2xl shadow-sm overflow-hidden">
          <div className="p-6 border-b border-border flex items-center gap-2">
            <Users size={20} className="text-link" aria-hidden="true" />
            <h2 id="users-heading" className="text-lg font-semibold text-foreground">User management</h2>
          </div>
          <CreateUserForm teams={teams} />

          {/* Handy: jeder Benutzer als eigener Block mit gestapeltem Formular */}
          <ul className="md:hidden divide-y divide-border border-t border-border" aria-label="Users">
            {users.map((u) => (
              <li key={u.id} className="p-4 space-y-3">
                <div>
                  <p className="font-medium text-foreground">{u.name || "Unnamed"}</p>
                  <p className="text-sm text-muted-foreground break-all">{u.email}</p>
                  <p className="text-xs text-muted-foreground mt-1"><span className={roleBadge(u.role)}>{u.role}</span> · joined {formatDate(u.createdAt)}</p>
                </div>
                <UserRoleForm userId={u.id} label={u.name || u.email || "user"} role={u.role} teamId={u.teamId} teams={teams} stacked />
              </li>
            ))}
          </ul>

          <div className="hidden md:block overflow-x-auto border-t border-border" role="region" aria-label="User table" tabIndex={0}>
            <table className="w-full text-sm text-left">
              <thead className="bg-muted/50 text-muted-foreground border-b border-border">
                <tr>
                  <th scope="col" className="px-6 py-4 font-medium">Name</th>
                  <th scope="col" className="px-6 py-4 font-medium">Email</th>
                  <th scope="col" className="px-6 py-4 font-medium text-right">Role and team</th>
                  <th scope="col" className="px-6 py-4 font-medium text-right">Joined</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {users.map((u) => (
                  <tr key={u.id} className="hover:bg-muted/30 transition-colors">
                    <td className="px-6 py-4 font-medium text-foreground">{u.name || "Unnamed"}</td>
                    <td className="px-6 py-4 text-muted-foreground">{u.email}</td>
                    <td className="px-6 py-3"><UserRoleForm userId={u.id} label={u.name || u.email || "user"} role={u.role} teamId={u.teamId} teams={teams} /></td>
                    <td className="px-6 py-4 text-right text-muted-foreground">{formatDate(u.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section aria-labelledby="cat-heading" className="bg-card glass-card border border-border rounded-2xl shadow-sm overflow-hidden">
          <div className="p-6 border-b border-border flex items-center gap-2">
            <Tag size={20} className="text-link" aria-hidden="true" />
            <h2 id="cat-heading" className="text-lg font-semibold text-foreground">Categories</h2>
          </div>
          <div className="overflow-x-auto" role="region" aria-label="Category table" tabIndex={0}>
            <table className="w-full text-sm text-left">
              <thead className="bg-muted/50 text-muted-foreground border-b border-border">
                <tr>
                  <th scope="col" className="px-6 py-4 font-medium">Name</th>
                  <th scope="col" className="px-6 py-4 font-medium">Description</th>
                  <th scope="col" className="px-6 py-4 font-medium">Team</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {categories.map((c) => (
                  <tr key={c.id} className="hover:bg-muted/30 transition-colors">
                    <td className="px-6 py-4 font-medium text-foreground">{c.name}</td>
                    <td className="px-6 py-4 text-muted-foreground">{c.description || "-"}</td>
                    <td className="px-6 py-4 text-muted-foreground">{c.team?.name ?? "-"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section aria-labelledby="audit-heading" className="bg-card glass-card border border-border rounded-2xl shadow-sm overflow-hidden">
          <div className="p-6 border-b border-border flex items-center gap-2">
            <ScrollText size={20} className="text-link" aria-hidden="true" />
            <h2 id="audit-heading" className="text-lg font-semibold text-foreground">Recent activity (audit log)</h2>
          </div>
          <ol className="p-6 space-y-2 text-sm">
            {auditEntries.length === 0 && <li className="text-muted-foreground">No entries yet.</li>}
            {auditEntries.map((e) => (
              <li key={e.id} className="text-muted-foreground">
                <time dateTime={e.createdAt.toISOString()} className="text-xs mr-2">{formatDateTime(e.createdAt)}</time>
                <span className="text-foreground">{e.actor?.name || e.actor?.email || "System"}</span> {describeAudit(e.action, e.details)}
              </li>
            ))}
          </ol>
        </section>
      </div>
    </>
  );
}
