"use client";

import { useEffect, useRef, useState } from "react";
import { updateTicket } from "@/app/(app)/tickets/[id]/actions";
import { REASON_CODES } from "@/lib/tickets";
import { useActionForm } from "./useActionForm";
import { allowedNextStatuses, computePriority, LEVELS, type Level } from "@/lib/sla";
import { FieldError, SubmitButton } from "./SubmitButton";
import { PriorityBadge, labelOf } from "./Badges";

type Staff = { id: string; name: string | null; email: string | null };

const field =
  "w-full bg-background border border-border rounded-lg py-2 px-3 text-sm text-foreground focus:ring-2 focus:ring-primary/50 outline-none aria-[invalid=true]:border-red-500";

export function TicketControls(props: {
  ticketId: string; status: string; impact: string; urgency: string; assigneeId: string | null; staff: Staff[]; version: string;
}) {
  const { state, pending, onSubmit } = useActionForm(updateTicket.bind(null, props.ticketId));
  const [impact, setImpact] = useState(props.impact as Level);
  const [urgency, setUrgency] = useState(props.urgency as Level);
  const [assignee, setAssignee] = useState(props.assigneeId ?? "");
  const err = state.fieldErrors ?? {};
  const needsReason = assignee !== (props.assigneeId ?? "");
  const formRef = useRef<HTMLFormElement>(null);
  // Nach dem Speichern den Grund leeren: er gehört zu dieser einen Änderung.
  useEffect(() => {
    const reason = formRef.current?.elements.namedItem("reason") as HTMLInputElement | null;
    if (state.ok && reason) reason.value = "";
  }, [state]);

  return (
    <form ref={formRef} onSubmit={onSubmit} className="space-y-3">
      <input type="hidden" name="version" value={props.version} />
      <h2 className="font-semibold text-lg border-b border-border pb-3">Manage</h2>
      <div>
        <label htmlFor="status" className="text-xs text-muted-foreground">Status</label>
        {/* Nur erlaubte Übergänge anbieten; der Server prüft sie trotzdem erneut. */}
        <select id="status" name="status" defaultValue={props.status} aria-invalid={!!err.status} aria-describedby="status-error" className={field}>
          {allowedNextStatuses(props.status).map((s) => <option key={s} value={s}>{labelOf(s)}</option>)}
        </select>
      </div>
      <FieldError id="status-error" messages={err.status} />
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
        <select id="assigneeId" name="assigneeId" value={assignee} onChange={(e) => setAssignee(e.target.value)} aria-invalid={!!err.assigneeId} aria-describedby="assignee-error" className={field}>
          <option value="">Unassigned</option>
          {props.staff.map((u) => <option key={u.id} value={u.id}>{u.name || u.email}</option>)}
        </select>
      </div>
      <FieldError id="assignee-error" messages={err.assigneeId} />
      <div>
        <label htmlFor="reasonCode" className="text-xs text-muted-foreground">Reason category</label>
        <select id="reasonCode" name="reasonCode" defaultValue="OTHER" className={field}>
          {REASON_CODES.map((c) => <option key={c} value={c}>{labelOf(c)}</option>)}
        </select>
      </div>
      <div>
        <label htmlFor="reason" className="text-xs text-muted-foreground">
          Reason (required for reassignment or lowering the priority){needsReason ? " (required)" : ""}
        </label>
        <input
          id="reason" name="reason" maxLength={300} required={needsReason} aria-invalid={!!err.reason}
          aria-describedby="reason-error" className={field} placeholder="e.g. needs network expertise"
        />
        <FieldError id="reason-error" messages={err.reason} />
      </div>
      <SubmitButton pending={pending} className="w-full">Save changes</SubmitButton>
      {state.error && <p role="alert" className="text-sm text-red-400">{state.error}</p>}
      <p role="status" aria-live="polite" className="text-sm text-green-400">{state.ok ? "Saved." : ""}</p>
    </form>
  );
}
