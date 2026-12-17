"use client";

import { useActionState } from "react";
import { markAllRead } from "@/app/(app)/notifications/actions";
import type { FormState } from "@/lib/tickets";
import { SubmitButton } from "./SubmitButton";

export function MarkReadForm() {
  const [, action] = useActionState<FormState, FormData>(markAllRead, {});
  return (
    <form action={action}>
      <SubmitButton className="!bg-secondary !text-secondary-foreground border border-border">Mark all as read</SubmitButton>
    </form>
  );
}
