"use client";

import { useEffect, useRef } from "react";
import { createUser, updateUser } from "@/app/(app)/admin/actions";
import { useActionForm } from "./useActionForm";
import { FieldError, SubmitButton } from "./SubmitButton";

type Team = { id: string; name: string };
const field =
  "w-full bg-background border border-border rounded-lg py-2 px-3 text-sm text-foreground focus:ring-2 focus:ring-primary/50 outline-none aria-[invalid=true]:border-red-500";

export function CreateUserForm({ teams }: { teams: Team[] }) {
  const { state, pending, onSubmit } = useActionForm(createUser);
  const ref = useRef<HTMLFormElement>(null);
  const err = state.fieldErrors ?? {};
  useEffect(() => { if (state.ok) ref.current?.reset(); }, [state]);

  return (
    <form ref={ref} onSubmit={onSubmit} className="p-6 grid grid-cols-1 md:grid-cols-6 gap-3 items-start" noValidate>
      <div className="md:col-span-1">
        <label htmlFor="new-name" className="text-xs text-muted-foreground">Name</label>
        <input id="new-name" name="name" required maxLength={100} aria-invalid={!!err.name} className={field} />
        <FieldError id="new-name-error" messages={err.name} />
      </div>
      <div className="md:col-span-2">
        <label htmlFor="new-email" className="text-xs text-muted-foreground">Email</label>
        <input id="new-email" name="email" type="email" required maxLength={254} autoComplete="off" aria-invalid={!!err.email} className={field} />
        <FieldError id="new-email-error" messages={err.email} />
      </div>
      <div>
        <label htmlFor="new-role" className="text-xs text-muted-foreground">Role</label>
        <select id="new-role" name="role" defaultValue="USER" className={field}>
          <option value="USER">User</option><option value="AGENT">Agent</option><option value="ADMIN">Admin</option>
        </select>
      </div>
      <div>
        <label htmlFor="new-team" className="text-xs text-muted-foreground">Team (staff)</label>
        <select id="new-team" name="teamId" defaultValue="" className={field}>
          <option value="">No team</option>
          {teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
        </select>
      </div>
      <div>
        <label htmlFor="new-password" className="text-xs text-muted-foreground">Initial password (min. 12)</label>
        <input id="new-password" name="password" type="password" required minLength={12} maxLength={72} autoComplete="new-password" aria-invalid={!!err.password} className={field} />
        <FieldError id="new-password-error" messages={err.password} />
      </div>
      <div className="md:col-span-6 flex items-center gap-4">
        <SubmitButton pending={pending}>Create user</SubmitButton>
        <p role="status" aria-live="polite" className={`text-sm ${state.error ? "text-red-500" : "text-green-500"}`}>
          {state.error ?? (state.ok ? "User created." : "")}
        </p>
      </div>
    </form>
  );
}

export function UserRoleForm({ userId, label, role, teamId, teams, stacked = false }: { userId: string; label: string; role: string; teamId: string | null; teams: Team[]; stacked?: boolean }) {
  const { state, pending, onSubmit } = useActionForm(updateUser.bind(null, userId));
  return (
    <form onSubmit={onSubmit} className={stacked ? "grid grid-cols-2 gap-2" : "flex items-center gap-2 justify-end"}>
      <label className="sr-only" htmlFor={`role-${userId}`}>Role for {label}</label>
      <select id={`role-${userId}`} name="role" defaultValue={role} className={`${field} ${stacked ? "" : "w-auto"}`}>
        <option value="USER">User</option><option value="AGENT">Agent</option><option value="ADMIN">Admin</option>
      </select>
      <label className="sr-only" htmlFor={`team-${userId}`}>Team for {label}</label>
      <select id={`team-${userId}`} name="teamId" defaultValue={teamId ?? ""} className={`${field} ${stacked ? "" : "w-auto"}`}>
        <option value="">No team</option>
        {teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
      </select>
      <SubmitButton pending={pending} className="!py-1.5 !px-3 text-sm">Save<span className="sr-only"> {label}</span></SubmitButton>
      <span role="status" aria-live="polite" className={`text-xs ${stacked ? "col-span-2" : "w-24"} text-left ${state.error ? "text-red-500" : "text-green-500"}`}>
        {state.error ?? (state.ok ? "Saved" : "")}
      </span>
    </form>
  );
}
