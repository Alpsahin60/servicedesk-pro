"use client";

import { useEffect, useRef } from "react";
import { addTimeEntry } from "@/app/(app)/tickets/[id]/time-actions";
import { FieldError, SubmitButton } from "./SubmitButton";
import { useActionForm } from "./useActionForm";

const field =
  "w-full bg-background border border-border rounded-lg py-2 px-3 text-sm text-foreground focus:ring-2 focus:ring-primary/50 outline-none aria-[invalid=true]:border-red-500";

export function TimeEntryForm({ ticketId }: { ticketId: string }) {
  const { state, pending, onSubmit } = useActionForm(addTimeEntry.bind(null, ticketId));
  const ref = useRef<HTMLFormElement>(null);
  const err = state.fieldErrors ?? {};
  useEffect(() => { if (state.ok) ref.current?.reset(); }, [state]);

  return (
    <form ref={ref} onSubmit={onSubmit} className="grid grid-cols-1 sm:grid-cols-6 gap-3 items-start" noValidate>
      <div className="sm:col-span-1">
        <label htmlFor="minutes" className="text-xs text-muted-foreground">Minutes</label>
        <input id="minutes" name="minutes" type="number" min={1} max={1440} step={1} required inputMode="numeric" aria-invalid={!!err.minutes} aria-describedby="minutes-error" className={field} />
        <FieldError id="minutes-error" messages={err.minutes} />
      </div>
      <div className="sm:col-span-3">
        <label htmlFor="time-note" className="text-xs text-muted-foreground">What was done</label>
        <input id="time-note" name="note" required maxLength={300} aria-invalid={!!err.note} aria-describedby="time-note-error" className={field} />
        <FieldError id="time-note-error" messages={err.note} />
      </div>
      <div className="sm:col-span-1 flex items-center gap-2 pt-6">
        <input id="billable" name="billable" type="checkbox" defaultChecked className="h-4 w-4" />
        <label htmlFor="billable" className="text-sm text-foreground">Billable</label>
      </div>
      <div className="sm:col-span-1 pt-5">
        <SubmitButton pending={pending} className="w-full">Add</SubmitButton>
      </div>
      {state.error && !state.fieldErrors && <p role="alert" className="sm:col-span-6 text-sm text-red-400">{state.error}</p>}
    </form>
  );
}
