"use client";

import { useActionState } from "react";
import Link from "next/link";
import { Save } from "lucide-react";
import { createTicket } from "@/app/tickets/new/actions";
import { PRIORITIES, type FormState } from "@/lib/tickets";
import { FieldError, SubmitButton } from "./SubmitButton";

const field =
  "w-full bg-background border border-border rounded-xl py-3 px-4 text-sm text-foreground focus:ring-2 focus:ring-primary/50 focus:border-primary outline-none transition-all aria-[invalid=true]:border-red-500";

export function NewTicketForm({ categories }: { categories: { id: string; name: string }[] }) {
  const [state, action] = useActionState<FormState, FormData>(createTicket, {});
  const err = state.fieldErrors ?? {};

  return (
    <form action={action} className="space-y-6" noValidate>
      {state.error && (
        <div role="alert" className="bg-red-500/10 border border-red-500/30 text-red-500 text-sm p-3 rounded-lg">
          {state.error}
        </div>
      )}

      <div className="space-y-2">
        <label htmlFor="title" className="text-sm font-medium text-foreground">Title</label>
        <input
          id="title" name="title" required minLength={3} maxLength={120}
          aria-invalid={!!err.title} aria-describedby="title-error"
          className={field} placeholder="Brief summary of the issue"
        />
        <FieldError id="title-error" messages={err.title} />
      </div>

      <div className="space-y-2">
        <label htmlFor="description" className="text-sm font-medium text-foreground">Description</label>
        <textarea
          id="description" name="description" required rows={5} minLength={5} maxLength={5000}
          aria-invalid={!!err.description} aria-describedby="description-error"
          className={`${field} resize-none`} placeholder="Detailed explanation of what happened..."
        />
        <FieldError id="description-error" messages={err.description} />
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="space-y-2">
          <label htmlFor="priority" className="text-sm font-medium text-foreground">Priority</label>
          <select id="priority" name="priority" defaultValue="MEDIUM" className={field}>
            {PRIORITIES.map((p) => (
              <option key={p} value={p}>{p.charAt(0) + p.slice(1).toLowerCase()}</option>
            ))}
          </select>
        </div>
        <div className="space-y-2">
          <label htmlFor="categoryId" className="text-sm font-medium text-foreground">Category</label>
          <select id="categoryId" name="categoryId" defaultValue="none" className={field}>
            <option value="none">-- select category --</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
        </div>
      </div>

      <div className="pt-4 flex justify-end gap-3">
        <Link href="/tickets" className="px-6 py-2.5 rounded-xl border border-border hover:bg-muted text-foreground font-medium transition-colors">
          Cancel
        </Link>
        <SubmitButton>
          <Save size={18} aria-hidden="true" /> Submit Ticket
        </SubmitButton>
      </div>
    </form>
  );
}
