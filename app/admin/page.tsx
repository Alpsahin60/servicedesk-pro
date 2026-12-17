import { requireUser } from "@/lib/session";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { audit as writeAudit } from "@/lib/audit";
import Link from "next/link";
import { publicUserSelect } from "@/lib/selects";
import { Shield, ArrowLeft, Users, Tag, ScrollText } from "lucide-react";
import { CreateUserForm, UserRoleForm } from "@/components/AdminForms";

export default async function AdminDashboard() {
  const user = await requireUser();

  if (user.role !== "ADMIN") {
    await writeAudit(prisma, user.id, "access.denied", "admin", "page");
    redirect("/");
  }

  // Nie den Passwort-Hash laden: nur die Felder, die angezeigt werden.
  const users = await prisma.user.findMany({
    orderBy: { createdAt: "desc" },
    select: { ...publicUserSelect, teamId: true, createdAt: true },
  });
  const teams = await prisma.team.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } });
  const categories = await prisma.category.findMany({
    orderBy: { name: "asc" },
    include: { team: { select: { name: true } } },
  });
  const audit = await prisma.auditLog.findMany({
    orderBy: { createdAt: "desc" },
    take: 15,
    select: { id: true, action: true, entity: true, createdAt: true, actor: { select: { email: true } } },
  });

  return (
    <div className="min-h-screen p-8 bg-background">
      <header className="flex items-center gap-4 mb-8 pb-4 border-b border-border">
        <Link href="/" aria-label="Back to dashboard" className="text-muted-foreground hover:text-foreground transition-colors">
          <ArrowLeft size={20} />
        </Link>
        <div className="flex items-center gap-2">
          <Shield className="text-brand" />
          <h1 className="text-2xl font-bold text-foreground">Admin Center</h1>
        </div>
      </header>

      <main className="max-w-6xl mx-auto animate-in space-y-8">
        
        {/* Users Section */}
        <div className="bg-card glass-card border border-border rounded-2xl shadow-sm overflow-hidden">
          <div className="p-6 border-b border-border flex items-center gap-2">
            <Users size={20} className="text-primary" />
            <h2 className="text-lg font-semibold text-foreground">User Management</h2>
          </div>
          <CreateUserForm teams={teams} />
          <div className="overflow-x-auto border-t border-border">
          <table className="w-full text-sm text-left min-w-[720px]">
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
                  <td className="px-6 py-4 font-medium text-foreground">{u.name || 'Unnamed'}</td>
                  <td className="px-6 py-4 text-muted-foreground">{u.email}</td>
                  <td className="px-6 py-3"><UserRoleForm userId={u.id} label={u.name || u.email || "user"} role={u.role} teamId={u.teamId} teams={teams} /></td>
                  <td className="px-6 py-4 text-right text-muted-foreground">
                    {u.createdAt.toISOString().slice(0, 10)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        </div>

        {/* Categories Section */}
        <div className="bg-card glass-card border border-border rounded-2xl shadow-sm overflow-hidden">
          <div className="p-6 border-b border-border flex items-center gap-2">
             <Tag size={20} className="text-primary" />
            <h2 className="text-lg font-semibold text-foreground">Categories</h2>
          </div>
          <table className="w-full text-sm text-left">
            <thead className="bg-muted/50 text-muted-foreground border-b border-border">
              <tr>
                <th className="px-6 py-4 font-medium">Name</th>
                <th className="px-6 py-4 font-medium">Description</th>
                <th className="px-6 py-4 font-medium">Team</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {categories.map((c) => (
                <tr key={c.id} className="hover:bg-muted/30 transition-colors">
                  <td className="px-6 py-4 font-medium text-foreground">{c.name}</td>
                  <td className="px-6 py-4 text-muted-foreground">{c.description || '-'}</td>
                  <td className="px-6 py-4 text-muted-foreground">{c.team?.name ?? '-'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <section aria-labelledby="audit-heading" className="bg-card glass-card border border-border rounded-2xl shadow-sm overflow-hidden">
          <div className="p-6 border-b border-border flex items-center gap-2">
            <ScrollText size={20} className="text-primary" />
            <h2 id="audit-heading" className="text-lg font-semibold text-foreground">Recent activity (audit log)</h2>
          </div>
          <ol className="p-6 space-y-1 text-sm">
            {audit.length === 0 && <li className="text-muted-foreground">No entries yet.</li>}
            {audit.map((e) => (
              <li key={e.id} className="text-muted-foreground">
                <time dateTime={e.createdAt.toISOString()} className="text-xs">{e.createdAt.toISOString().slice(0, 16).replace("T", " ")}</time>{" "}
                <span className="text-foreground">{e.action}</span> on {e.entity} by {e.actor?.email ?? "system"}
              </li>
            ))}
          </ol>
        </section>
      </main>
    </div>
  );
}
