import { requireUser } from "@/lib/session";
import Link from "next/link";
import { SignOutButton } from "@/components/SignOutButton";
import { TicketIcon, Users, CheckCircle2, Clock, Loader, UserX, AlarmClock, Hourglass } from "lucide-react";
import { getDashboardStats } from "@/lib/stats";

export default async function Home() {
  const user = await requireUser();
  const stats = await getDashboardStats(user);
  const cards = [
    { label: "Total", value: stats.total, icon: TicketIcon, color: "text-primary", href: "/tickets" },
    { label: "Open", value: stats.open, icon: Clock, color: "text-brand", href: "/tickets?status=OPEN" },
    { label: "In Progress", value: stats.inProgress, icon: Loader, color: "text-blue-500", href: "/tickets?status=IN_PROGRESS" },
    { label: "Resolved", value: stats.done, icon: CheckCircle2, color: "text-green-500", href: "/tickets?status=RESOLVED" },
    { label: "Overdue", value: stats.overdue, icon: AlarmClock, color: "text-red-500", href: "/tickets?due=overdue" },
    { label: "Due soon", value: stats.dueSoon, icon: Hourglass, color: "text-amber-500", href: "/tickets?due=soon" },
    ...(stats.unassigned !== null
      ? [{ label: "Unassigned", value: stats.unassigned, icon: UserX, color: "text-orange-500", href: "/tickets?unassigned=1" }]
      : []),
  ];

  return (
    <div className="min-h-screen p-8 bg-background">
      <header className="flex justify-between items-center mb-8 pb-4 border-b border-border">
        <h1 className="text-2xl font-bold text-foreground">Dashboard</h1>
        <div className="flex items-center gap-4">
          <div className="text-right">
            <p className="font-medium text-sm text-foreground">{user.name}</p>
            <p className="text-xs text-primary capitalize font-medium">Role: {user.role}</p>
          </div>
          <Link
            href="/account"
            className="text-sm text-muted-foreground hover:text-foreground underline-offset-4 hover:underline"
          >
            Account
          </Link>
          <SignOutButton />
        </div>
      </header>
      
      <main className="max-w-6xl mx-auto animate-in">
        <section aria-label="Ticket statistics" className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-8">
          {cards.map(({ label, value, icon: Icon, color, href }) => (
            <Link key={label} href={href} className="bg-card border border-border p-5 rounded-2xl shadow-sm relative overflow-hidden group hover:border-primary/40 focus-visible:outline-2 focus-visible:outline-primary transition-colors">
              <div className="absolute top-0 right-0 p-5 opacity-10 group-hover:scale-110 transition-transform" aria-hidden="true">
                <Icon size={40} />
              </div>
              <h3 className="font-medium text-muted-foreground mb-2 flex items-center gap-2 text-sm">
                <Icon size={16} className={color} aria-hidden="true" /> {label}
              </h3>
              <p className="text-4xl font-bold text-foreground">{value}</p>
            </Link>
          ))}
        </section>

        <div className="bg-card border border-border rounded-2xl shadow-sm overflow-hidden">
          <div className="p-6 border-b border-border">
            <h2 className="text-lg font-semibold text-foreground">Quick Actions</h2>
          </div>
          <div className="p-6 flex flex-wrap gap-6 justify-center md:justify-start">
            <Link href="/tickets" className="flex flex-col items-center gap-3 text-muted-foreground hover:text-primary transition-colors group w-32">
               <div className="w-14 h-14 rounded-full bg-secondary border border-border flex items-center justify-center group-hover:bg-primary/10 group-hover:border-primary/30 transition-all shadow-sm">
                 <TicketIcon size={24} className="group-hover:scale-110 transition-transform" />
               </div>
               <span className="font-medium group-hover:underline text-center">All Tickets</span>
            </Link>
            <Link href="/tickets/new" className="flex flex-col items-center gap-3 text-muted-foreground hover:text-primary transition-colors group w-32">
               <div className="w-14 h-14 rounded-full bg-secondary border border-border flex items-center justify-center group-hover:bg-primary/10 group-hover:border-primary/30 transition-all shadow-sm">
                 <CheckCircle2 size={24} className="group-hover:scale-110 transition-transform" />
               </div>
               <span className="font-medium group-hover:underline text-center">New Ticket</span>
            </Link>
            {user.role === "ADMIN" && (
              <Link href="/admin" className="flex flex-col items-center gap-3 text-muted-foreground hover:text-brand transition-colors group w-32">
                 <div className="w-14 h-14 rounded-full bg-secondary border border-border flex items-center justify-center group-hover:bg-brand/10 group-hover:border-brand/30 transition-all shadow-sm">
                   <Users size={24} className="group-hover:scale-110 transition-transform text-foreground group-hover:text-brand" />
                 </div>
                 <span className="font-medium group-hover:underline text-center">Admin Panel</span>
              </Link>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
