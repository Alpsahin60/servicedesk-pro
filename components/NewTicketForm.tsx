"use client";

import { useActionState, useState } from "react";
import Link from "next/link";
import { Save } from "lucide-react";
import { createTicket } from "@/app/tickets/new/actions";
import type { FormState } from "@/lib/tickets";
import { computePriority, type Level } from "@/lib/sla";
import { PriorityBadge } from "./Badges";
import { FieldError, SubmitButton } from "./SubmitButton";

const field =
  "w-full bg-background border border-border rounded-xl py-3 px-4 text-sm text-foreground focus:ring-2 focus:ring-primary/50 focus:border-primary outline-none transition-all aria-[invalid=true]:border-red-500";

export function NewTicketForm({ categories, isStaff }: { categories: { id: string; name: string }[]; isStaff: boolean }) {
  const [state, action] = useActionState<FormState, FormData>(createTicket, {});
  const err = state.fieldErrors ?? {};
  // Vorschau mit derselben Matrix wie auf dem Server; verbindlich ist nur die Berechnung des Servers.
  const [impact, setImpact] = useState<Level>("MEDIUM");
  const [urgency, setUrgency] = useState<Level>("MEDIUM");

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

      <div className="space-y-2">
        <label htmlFor="categoryId" className="text-sm font-medium text-foreground">Category</label>
        <select
          id="categoryId" name="categoryId" required defaultValue=""
          aria-invalid={!!err.categoryId} aria-describedby="category-error" className={field}
        >
          <option value="" disabled>Choose a category…</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>{c.name}</option>
          ))}
        </select>
        <FieldError id="category-error" messages={err.categoryId} />
      </div>

      <fieldset className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <legend className="text-sm font-medium text-foreground mb-2">How serious is it?</legend>
        <div className="space-y-2">
          <label htmlFor="impact" className="text-xs text-muted-foreground">Impact: who is affected?{!isStaff && " (company-wide impact is set by the service desk)"}</label>
          <select id="impact" name="impact" value={impact} onChange={(e) => setImpact(e.target.value as Level)} aria-invalid={!!err.impact} className={field}>
            <option value="LOW">Only me</option>
            <option value="MEDIUM">Several people or a team</option>
            {isStaff && <option value="HIGH">The whole company or business-critical</option>}
          </select>
        </div>
        <div className="space-y-2">
          <label htmlFor="urgency" className="text-xs text-muted-foreground">Urgency: how soon is a fix needed?</label>
          <select id="urgency" name="urgency" value={urgency} onChange={(e) => setUrgency(e.target.value as Level)} className={field}>
            <option value="LOW">Can wait</option>
            <option value="MEDIUM">Work is hindered</option>
            <option value="HIGH">Work is blocked</option>
          </select>
        </div>
        <p className="sm:col-span-2 text-sm text-muted-foreground flex items-center gap-2" aria-live="polite">
          Resulting priority: <PriorityBadge priority={computePriority(impact, urgency)} />
        </p>
      </fieldset>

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
