"use client";

import { useActionState } from "react";
import { updateTicket } from "@/app/tickets/[id]/actions";
import { PRIORITIES, STATUSES, type FormState } from "@/lib/tickets";
import { SubmitButton } from "./SubmitButton";

type Staff = { id: string; name: string | null; email: string | null };

const field =
  "w-full bg-background border border-border rounded-lg py-2 px-3 text-sm text-foreground focus:ring-2 focus:ring-primary/50 outline-none";
const label = (s: string) => s.charAt(0) + s.slice(1).toLowerCase().replace("_", " ");

export function TicketControls(props: {
  ticketId: string; status: string; priority: string; assigneeId: string | null; staff: Staff[];
}) {
  const [state, action] = useActionState<FormState, FormData>(updateTicket.bind(null, props.ticketId), {});

  return (
    <form action={action} className="space-y-3">
      <h3 className="font-semibold text-lg border-b border-border pb-3">Manage</h3>
      <div>
        <label htmlFor="status" className="text-xs text-muted-foreground">Status</label>
        <select id="status" name="status" defaultValue={props.status} className={field}>
          {STATUSES.map((s) => <option key={s} value={s}>{label(s)}</option>)}
        </select>
      </div>
      <div>
        <label htmlFor="priority" className="text-xs text-muted-foreground">Priority</label>
        <select id="priority" name="priority" defaultValue={props.priority} className={field}>
          {PRIORITIES.map((p) => <option key={p} value={p}>{label(p)}</option>)}
        </select>
      </div>
      <div>
        <label htmlFor="assigneeId" className="text-xs text-muted-foreground">Assignee</label>
        <select id="assigneeId" name="assigneeId" defaultValue={props.assigneeId ?? ""} className={field}>
          <option value="">Unassigned</option>
          {props.staff.map((u) => <option key={u.id} value={u.id}>{u.name || u.email}</option>)}
        </select>
      </div>
      <SubmitButton className="w-full">Save changes</SubmitButton>
      <p role="status" aria-live="polite" className={`text-xs ${state.error ? "text-red-500" : "text-green-500"}`}>
        {state.error ?? (state.ok ? "Saved." : "")}
      </p>
    </form>
  );
}
