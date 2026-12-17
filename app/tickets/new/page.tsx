import { requireUser } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { NewTicketForm } from "@/components/NewTicketForm";

export default async function NewTicketPage() {
  const user = await requireUser();

  const categories = await prisma.category.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } });

  return (
    <div className="min-h-screen p-8 bg-background">
      <header className="flex items-center gap-4 mb-8 pb-4 border-b border-border">
        <Link href="/tickets" aria-label="Back to tickets" className="text-muted-foreground hover:text-foreground transition-colors">
          <ArrowLeft size={20} />
        </Link>
        <h1 className="text-2xl font-bold text-foreground">Create New Ticket</h1>
      </header>

      <main className="max-w-2xl mx-auto animate-in">
        <div className="bg-card glass-card border border-border p-8 rounded-2xl shadow-xl">
          <NewTicketForm categories={categories} isStaff={user.role !== "USER"} />
        </div>
      </main>
    </div>
  );
}
