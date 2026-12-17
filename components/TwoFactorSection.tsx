"use client";

import { useState, useTransition } from "react";
import { confirmTwoFactor, disableTwoFactor, startTwoFactor } from "@/app/(app)/account/two-factor-actions";
import type { FormState } from "@/lib/tickets";
import { FieldError, SubmitButton } from "./SubmitButton";
import { useActionForm } from "./useActionForm";

const field =
  "w-full bg-background border border-border rounded-xl py-3 px-4 text-sm text-foreground focus:ring-2 focus:ring-primary/50 focus:border-primary outline-none aria-[invalid=true]:border-red-500";

export function TwoFactorSection({ enabled, required }: { enabled: boolean; required: boolean }) {
  const [setup, setSetup] = useState<FormState["payload"] | null>(null);
  const [startError, setStartError] = useState<string | null>(null);
  const [starting, startTransition] = useTransition();
  const confirm = useActionForm(confirmTwoFactor);
  const off = useActionForm(disableTwoFactor);
  const recoveryCodes = confirm.state.payload?.recoveryCodes;

  const begin = () =>
    startTransition(async () => {
      const result = await startTwoFactor();
      if (result.ok) setSetup(result.payload ?? null);
      else setStartError(result.error ?? "Could not start the setup.");
    });

  // Nach erfolgreicher Bestätigung: Wiederherstellungscodes einmalig anzeigen.
  if (recoveryCodes) {
    return (
      <div className="space-y-4">
        <p role="status" className="text-green-400 font-medium">Two-factor authentication is on.</p>
        <p className="text-sm text-muted-foreground">
          Save these recovery codes now. Each one works once if you lose your device. They are shown only this time.
        </p>
        <ul className="grid grid-cols-2 gap-2 font-mono text-sm bg-muted/40 border border-border rounded-xl p-4" aria-label="Recovery codes">
          {recoveryCodes.map((c) => <li key={c}>{c}</li>)}
        </ul>
        <button type="button" onClick={() => window.location.reload()} className="text-link hover:underline text-sm">I have saved them</button>
      </div>
    );
  }

  if (enabled) {
    return (
      <div className="space-y-4">
        <p className="text-green-400 font-medium">Two-factor authentication is on.</p>
        {required ? (
          <p className="text-sm text-muted-foreground">It is required for your role and cannot be turned off.</p>
        ) : (
          <form onSubmit={off.onSubmit} className="space-y-3" noValidate>
            <label htmlFor="disable-password" className="text-sm font-medium text-foreground">Password (to turn it off)</label>
            <input id="disable-password" name="password" type="password" required autoComplete="current-password" aria-invalid={!!off.state.fieldErrors?.password} aria-describedby="disable-password-error" className={field} />
            <FieldError id="disable-password-error" messages={off.state.fieldErrors?.password} />
            {off.state.error && !off.state.fieldErrors && <p role="alert" className="text-sm text-red-400">{off.state.error}</p>}
            {off.state.ok && <p role="status" className="text-sm text-green-400">Turned off. Reload the page.</p>}
            <SubmitButton pending={off.pending}>Turn off two-factor authentication</SubmitButton>
          </form>
        )}
      </div>
    );
  }

  if (!setup) {
    return (
      <div className="space-y-4">
        <p className="text-sm text-muted-foreground">
          Add a second step to your sign-in with an authenticator app (any TOTP app works).
          {required && " It is required for your role."}
        </p>
        {startError && <p role="alert" className="text-sm text-red-400">{startError}</p>}
        <button
          type="button" onClick={begin} disabled={starting} aria-busy={starting}
          className="bg-primary hover:bg-primary/90 text-white px-5 py-2.5 rounded-xl font-medium shadow-sm disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
        >
          Set up two-factor authentication
        </button>
      </div>
    );
  }

  return (
    <form onSubmit={confirm.onSubmit} className="space-y-4" noValidate>
      <p className="text-sm text-muted-foreground">
        1. In your authenticator app choose &ldquo;enter a setup key&rdquo; and type this key (type: time based):
      </p>
      <p className="font-mono text-base tracking-wider bg-muted/40 border border-border rounded-xl p-3 break-all select-all" aria-label="Setup key">{setup?.secret}</p>
      <p className="text-xs text-muted-foreground break-all">Or open this link on the device with the app: <span className="select-all">{setup?.uri}</span></p>
      <p className="text-sm text-muted-foreground">2. Enter the 6-digit code the app shows to confirm.</p>
      <label htmlFor="totp-code" className="sr-only">6-digit code</label>
      <input id="totp-code" name="code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} required aria-invalid={!!confirm.state.fieldErrors?.code} aria-describedby="totp-code-error" className={field} />
      <FieldError id="totp-code-error" messages={confirm.state.fieldErrors?.code} />
      {confirm.state.error && !confirm.state.fieldErrors && <p role="alert" className="text-sm text-red-400">{confirm.state.error}</p>}
      <SubmitButton pending={confirm.pending}>Confirm and turn on</SubmitButton>
    </form>
  );
}
