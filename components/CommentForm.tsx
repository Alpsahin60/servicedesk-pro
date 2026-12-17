"use client";

import { useEffect, useRef } from "react";
import { addComment } from "@/app/(app)/tickets/[id]/actions";
import { FieldError, SubmitButton } from "./SubmitButton";
import { useActionForm } from "./useActionForm";

export function CommentForm({ ticketId }: { ticketId: string }) {
  const { state, pending, onSubmit } = useActionForm(addComment.bind(null, ticketId));
  const formRef = useRef<HTMLFormElement>(null);

  // Das Feld wird nur nach Erfolg geleert; bei einem Fehler bleibt der geschriebene Text erhalten.
  useEffect(() => {
    if (state.ok) formRef.current?.reset();
  }, [state]);

  return (
    <form ref={formRef} onSubmit={onSubmit} className="mt-4 pt-4 border-t border-border space-y-2">
      <label htmlFor="content" className="sr-only">Add a comment</label>
      <div className="flex flex-col sm:flex-row gap-3">
        <textarea
          id="content" name="content" required rows={2} maxLength={2000}
          aria-invalid={!!state.fieldErrors?.content} aria-describedby="content-error"
          className="flex-1 bg-background border border-border rounded-xl p-3 text-sm resize-none focus:ring-2 focus:ring-primary/50 focus:border-primary outline-none"
          placeholder="Add a comment..."
        />
        <SubmitButton pending={pending} className="self-end">Post</SubmitButton>
      </div>
      <FieldError id="content-error" messages={state.fieldErrors?.content} />
      {state.error && !state.fieldErrors && <p role="alert" className="text-sm text-red-400">{state.error}</p>}
    </form>
  );
}
