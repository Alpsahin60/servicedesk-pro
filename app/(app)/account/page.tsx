import { requireUser } from "@/lib/session";
import { ChangePasswordForm } from "@/components/ChangePasswordForm";
import { PageHeader } from "@/components/PageHeader";

export const metadata = { title: "Account" };

export default async function AccountPage() {
  const user = await requireUser();
  return (
    <>
      <PageHeader title="My account" subtitle={`${user.email} · ${user.role}`} />
      <section aria-labelledby="pw-heading" className="max-w-md bg-card glass-card border border-border p-6 sm:p-8 rounded-2xl shadow-xl">
        <h2 id="pw-heading" className="text-lg font-semibold mb-4">Change password</h2>
        <ChangePasswordForm />
      </section>
    </>
  );
}
