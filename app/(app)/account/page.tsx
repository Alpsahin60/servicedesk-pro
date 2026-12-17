import { requireUser } from "@/lib/session";
import { ChangePasswordForm } from "@/components/ChangePasswordForm";
import { PageHeader } from "@/components/PageHeader";
import { TwoFactorSection } from "@/components/TwoFactorSection";
import { prisma } from "@/lib/prisma";
import { twoFactorRequiredFor } from "@/lib/two-factor";

export const metadata = { title: "Account" };

export default async function AccountPage() {
  const user = await requireUser();
  const record = await prisma.user.findUnique({ where: { id: user.id }, select: { totpEnabled: true } });
  return (
    <>
      <PageHeader title="My account" subtitle={`${user.email} · ${user.role}`} />
      <section aria-labelledby="pw-heading" className="max-w-md bg-card glass-card border border-border p-6 sm:p-8 rounded-2xl shadow-xl">
        <h2 id="pw-heading" className="text-lg font-semibold mb-4">Change password</h2>
        <ChangePasswordForm />
      </section>
      <section aria-labelledby="tfa-heading" className="max-w-md mt-6 bg-card glass-card border border-border p-6 sm:p-8 rounded-2xl shadow-xl">
        <h2 id="tfa-heading" className="text-lg font-semibold mb-4">Two-factor authentication</h2>
        <TwoFactorSection enabled={Boolean(record?.totpEnabled)} required={twoFactorRequiredFor(user.role)} />
      </section>
    </>
  );
}
