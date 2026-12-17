"use client";

import { useActionState, useState } from "react";
import Link from "next/link";
import { Save } from "lucide-react";
import { createTicket } from "@/app/(app)/tickets/new/actions";
import type { FormState } from "@/lib/tickets";
import { computePriority, type Level } from "@/lib/sla";
import { PriorityBadge } from "./Badges";
import { FieldError, SubmitButton } from "./SubmitButton";

const field =
  "w-full bg-background border border-border rounded-xl py-3 px-4 text-sm text-foreground focus:ring-2 focus:ring-primary/50 focus:border-primary outline-none transition-all aria-[invalid=true]:border-red-500";

type Props = { categories: { id: string; name: string }[]; isStaff: boolean };

export function NewTicketForm(props: Props) {
  const [state, action] = useActionState<FormState, FormData>(createTicket, {});
  // React 19 setzt ein Formular nach jeder Aktion zurück. Damit nach einem Fehler nichts verloren geht, wird das Formular mit den
  // zurückgegebenen Werten neu aufgebaut (key) und diese dienen als Startwerte.
  const v = state.values;
  const formKey = v ? [v.title, v.description, v.categoryId, v.impact, v.urgency, state.error].join("\u0001") : "initial";
  return <TicketFormFields key={formKey} {...props} state={state} action={action} />;
}

function TicketFormFields({ categories, isStaff, state, action }: Props & { state: FormState; action: (formData: FormData) => void }) {
  const err = state.fieldErrors ?? {};
  const v = state.values;
  // Vorschau mit derselben Matrix wie auf dem Server; verbindlich ist nur die Berechnung des Servers.
  const [impact, setImpact] = useState<Level>((v?.impact as Level) ?? "MEDIUM");
  const [urgency, setUrgency] = useState<Level>((v?.urgency as Level) ?? "MEDIUM");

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
          id="title" name="title" required minLength={3} maxLength={120} defaultValue={v?.title}
          aria-invalid={!!err.title} aria-describedby="title-error"
          className={field} placeholder="Brief summary of the issue"
        />
        <FieldError id="title-error" messages={err.title} />
      </div>

      <div className="space-y-2">
        <label htmlFor="description" className="text-sm font-medium text-foreground">Description</label>
        <textarea
          id="description" name="description" required rows={5} minLength={5} maxLength={5000} defaultValue={v?.description}
          aria-invalid={!!err.description} aria-describedby="description-error"
          className={`${field} resize-none`} placeholder="Detailed explanation of what happened..."
        />
        <FieldError id="description-error" messages={err.description} />
      </div>

      <div className="space-y-2">
        <label htmlFor="categoryId" className="text-sm font-medium text-foreground">Category</label>
        <select
          id="categoryId" name="categoryId" required defaultValue={v?.categoryId ?? ""}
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
          <select id="impact" name="impact" defaultValue={v?.impact ?? "MEDIUM"} onChange={(e) => setImpact(e.target.value as Level)} aria-invalid={!!err.impact} className={field}>
            <option value="LOW">Only me</option>
            <option value="MEDIUM">Several people or a team</option>
            {isStaff && <option value="HIGH">The whole company or business-critical</option>}
          </select>
        </div>
        <div className="space-y-2">
          <label htmlFor="urgency" className="text-xs text-muted-foreground">Urgency: how soon is a fix needed?</label>
          <select id="urgency" name="urgency" defaultValue={v?.urgency ?? "MEDIUM"} onChange={(e) => setUrgency(e.target.value as Level)} className={field}>
            <option value="LOW">Can wait</option>
            <option value="MEDIUM">Work is hindered</option>
            <option value="HIGH">Work is blocked</option>
          </select>
        </div>
        <p className="sm:col-span-2 text-sm text-muted-foreground flex items-center gap-2" aria-live="polite">
          Resulting priority: <PriorityBadge priority={computePriority(impact, urgency)} />
        </p>
      </fieldset>

      <div className="pt-4 flex flex-col-reverse sm:flex-row sm:justify-end gap-3">
        <Link href="/tickets" className="px-6 py-2.5 rounded-xl border border-border hover:bg-muted text-foreground font-medium transition-colors text-center">
          Cancel
        </Link>
        <SubmitButton className="w-full sm:w-auto">
          <Save size={18} aria-hidden="true" /> Submit ticket
        </SubmitButton>
      </div>
    </form>
  );
}
