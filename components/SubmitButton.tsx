"use client";

import { useFormStatus } from "react-dom";
import { Loader2 } from "lucide-react";

export function SubmitButton({ children, className = "", pending: pendingProp }: { children: React.ReactNode; className?: string; pending?: boolean }) {
  // Mit useActionForm (onSubmit) kommt der Zustand als Prop, bei normalen Formularen aus useFormStatus.
  const status = useFormStatus();
  const pending = pendingProp ?? status.pending;
  return (
    <button
      type="submit"
      disabled={pending}
      aria-busy={pending}
      className={`flex items-center justify-center gap-2 bg-primary hover:bg-primary/90 text-white px-5 py-2.5 rounded-xl font-medium shadow-sm transition-all active:scale-95 disabled:opacity-60 disabled:active:scale-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${className}`}
    >
      {pending && <Loader2 size={16} className="animate-spin" aria-hidden="true" />}
      {children}
    </button>
  );
}

export function FieldError({ id, messages }: { id: string; messages?: string[] }) {
  // Der Container ist immer vorhanden: aria-describedby zeigt so nie auf eine fehlende ID, und Screenreader
  // melden Inhalte, die in einen schon bestehenden Hinweisbereich eingefügt werden.
  return (
    <p id={id} role="alert" className="text-sm text-red-400 mt-1 empty:hidden">
      {messages?.[0]}
    </p>
  );
}
