import { NotFoundCard } from "@/components/NotFoundCard";

export const metadata = { title: "Page not found" };

export default function NotFound() {
  return (
    <div className="min-h-screen bg-background px-4">
      <NotFoundCard title="Page not found" text="The page you are looking for does not exist or you are not allowed to see it." href="/" linkLabel="Back to the dashboard" />
    </div>
  );
}
