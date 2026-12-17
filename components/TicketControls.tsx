"use client";

import { useActionState, useState } from "react";
import { updateTicket } from "@/app/tickets/[id]/actions";
import type { FormState } from "@/lib/tickets";
import { allowedNextStatuses, computePriority, LEVELS, type Level } from "@/lib/sla";
import { FieldError, SubmitButton } from "./SubmitButton";
import { PriorityBadge, labelOf } from "./Badges";

type Staff = { id: string; name: string | null; email: string | null };

const field =
  "w-full bg-background border border-border rounded-lg py-2 px-3 text-sm text-foreground focus:ring-2 focus:ring-primary/50 outline-none aria-[invalid=true]:border-red-500";

export function TicketControls(props: {
  ticketId: string; status: string; impact: string; urgency: string; assigneeId: string | null; staff: Staff[];
}) {
  const [state, action] = useActionState<FormState, FormData>(updateTicket.bind(null, props.ticketId), {});
  const [impact, setImpact] = useState(props.impact as Level);
  const [urgency, setUrgency] = useState(props.urgency as Level);
  const [assignee, setAssignee] = useState(props.assigneeId ?? "");
  const err = state.fieldErrors ?? {};
  const needsReason = assignee !== (props.assigneeId ?? "");

  return (
    <form action={action} className="space-y-3">
      <h3 className="font-semibold text-lg border-b border-border pb-3">Manage</h3>
      <div>
        <label htmlFor="status" className="text-xs text-muted-foreground">Status</label>
        {/* Nur erlaubte Übergänge anbieten; der Server prüft sie trotzdem erneut. */}
        <select id="status" name="status" defaultValue={props.status} aria-invalid={!!err.status} className={field}>
          {allowedNextStatuses(props.status).map((s) => <option key={s} value={s}>{labelOf(s)}</option>)}
        </select>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <div>
          <label htmlFor="impact" className="text-xs text-muted-foreground">Impact</label>
          <select id="impact" name="impact" value={impact} onChange={(e) => setImpact(e.target.value as Level)} className={field}>
            {LEVELS.map((l) => <option key={l} value={l}>{labelOf(l)}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor="urgency" className="text-xs text-muted-foreground">Urgency</label>
          <select id="urgency" name="urgency" value={urgency} onChange={(e) => setUrgency(e.target.value as Level)} className={field}>
            {LEVELS.map((l) => <option key={l} value={l}>{labelOf(l)}</option>)}
          </select>
        </div>
      </div>
      <p className="text-xs text-muted-foreground flex items-center gap-2" aria-live="polite">
        Priority: <PriorityBadge priority={computePriority(impact, urgency)} />
      </p>
      <div>
        <label htmlFor="assigneeId" className="text-xs text-muted-foreground">Assignee</label>
        <select id="assigneeId" name="assigneeId" value={assignee} onChange={(e) => setAssignee(e.target.value)} aria-invalid={!!err.assigneeId} className={field}>
          <option value="">Unassigned</option>
          {props.staff.map((u) => <option key={u.id} value={u.id}>{u.name || u.email}</option>)}
        </select>
      </div>
      <div>
        <label htmlFor="reason" className="text-xs text-muted-foreground">
          Reason for reassignment{needsReason ? " (required)" : ""}
        </label>
        <input
          id="reason" name="reason" maxLength={300} required={needsReason} aria-invalid={!!err.reason}
          aria-describedby="reason-error" className={field} placeholder="e.g. needs network expertise"
        />
        <FieldError id="reason-error" messages={err.reason} />
      </div>
      <SubmitButton className="w-full">Save changes</SubmitButton>
      <p role="status" aria-live="polite" className={`text-xs ${state.error ? "text-red-500" : "text-green-500"}`}>
        {state.error ?? (state.ok ? "Saved." : "")}
      </p>
    </form>
  );
}
