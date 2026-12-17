import { requireUser } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { PageHeader } from "@/components/PageHeader";
import { NewTicketForm } from "@/components/NewTicketForm";

export const metadata = { title: "New ticket" };

export default async function NewTicketPage() {
  const user = await requireUser();

  const categories = await prisma.category.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } });

  return (
    <>
      <PageHeader title="Create new ticket" subtitle="Describe the problem. The category decides which team picks it up." back={{ href: "/tickets", label: "Back to tickets" }} />
      <div className="max-w-2xl bg-card glass-card border border-border p-6 sm:p-8 rounded-2xl shadow-xl">
        <NewTicketForm categories={categories} isStaff={user.role !== "USER"} />
      </div>
    </>
  );
}
