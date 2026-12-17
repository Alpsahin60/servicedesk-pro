import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { requireUser } from "@/lib/session";
import { ChangePasswordForm } from "@/components/ChangePasswordForm";

export default async function AccountPage() {
  const user = await requireUser();
  return (
    <div className="min-h-screen p-4 sm:p-8 bg-background">
      <header className="flex items-center gap-4 mb-8 pb-4 border-b border-border">
        <Link href="/" aria-label="Back to dashboard" className="text-muted-foreground hover:text-foreground transition-colors">
          <ArrowLeft size={20} />
        </Link>
        <div>
          <h1 className="text-2xl font-bold text-foreground">My account</h1>
          <p className="text-sm text-muted-foreground">{user.email} · {user.role}</p>
        </div>
      </header>
      <main className="max-w-md mx-auto animate-in">
        <section aria-labelledby="pw-heading" className="bg-card glass-card border border-border p-8 rounded-2xl shadow-xl">
          <h2 id="pw-heading" className="text-lg font-semibold mb-4">Change password</h2>
          <ChangePasswordForm />
        </section>
      </main>
    </div>
  );
}
