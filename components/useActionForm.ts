"use client";

import { startTransition, useActionState, type FormEvent } from "react";
import type { FormState } from "@/lib/tickets";

/**
 * Formular-Aktion ohne automatisches Zurücksetzen.
 * React 19 setzt Formulare mit `action={...}` nach dem Absenden zurück; bei Auswahllisten, deren Wert von Props abhängt,
 * stünden danach andere Werte im Feld als auf dem Server (z. B. Auswirkung "Low"), und die nächste Speicherung würde
 * unbemerkt Daten ändern. Mit onSubmit bleibt der Zustand des Formulars unter unserer Kontrolle.
 */
export function useActionForm(action: (prev: FormState, formData: FormData) => Promise<FormState>) {
  const [state, dispatch, pending] = useActionState<FormState, FormData>(action, {});
  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    startTransition(() => dispatch(data));
  };
  return { state, pending, onSubmit };
}
