import { NotFoundCard } from "@/components/NotFoundCard";

export const metadata = { title: "Ticket not found" };

export default function TicketNotFound() {
  return <NotFoundCard title="Ticket not found" text="This ticket does not exist or you are not allowed to see it." href="/tickets" linkLabel="Back to tickets" />;
}
