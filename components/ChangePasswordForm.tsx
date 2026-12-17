"use client";

import { useActionState, useEffect } from "react";
import { signOut } from "next-auth/react";
import { changePassword } from "@/app/(app)/account/actions";
import type { FormState } from "@/lib/tickets";
import { FieldError, SubmitButton } from "./SubmitButton";

const field =
  "w-full bg-background border border-border rounded-xl py-3 px-4 text-sm text-foreground focus:ring-2 focus:ring-primary/50 focus:border-primary outline-none aria-[invalid=true]:border-red-500";

const FIELDS = [
  { name: "currentPassword", label: "Current password", kind: "current" },
  { name: "newPassword", label: "New password (min. 12 characters)", kind: "new" },
  { name: "confirmPassword", label: "Repeat new password", kind: "new" },
] as const;

export function ChangePasswordForm() {
  const [state, action] = useActionState<FormState, FormData>(changePassword, {});
  const err = state.fieldErrors ?? {};

  // Alle Sessions sind nach der Änderung ungültig: sauber abmelden und neu anmelden lassen.
  useEffect(() => {
    if (!state.ok) return;
    const t = setTimeout(() => signOut({ callbackUrl: "/login" }), 1500);
    return () => clearTimeout(t);
  }, [state.ok]);

  return (
    <form action={action} className="space-y-5" noValidate>
      {state.error && !state.fieldErrors && <p role="alert" className="text-sm text-red-500">{state.error}</p>}
      {state.ok && <p role="status" className="text-sm text-green-500">Password changed. Signing you out…</p>}
      {FIELDS.map(({ name, label, kind }) => (
        <div key={name} className="space-y-2">
          <label htmlFor={name} className="text-sm font-medium text-foreground">{label}</label>
          <input
            id={name} name={name} type="password" required maxLength={128}
            autoComplete={`${kind}-password`}
            aria-invalid={!!err[name]} aria-describedby={`${name}-error`} className={field}
          />
          <FieldError id={`${name}-error`} messages={err[name]} />
        </div>
      ))}
      <SubmitButton>Change password</SubmitButton>
    </form>
  );
}
