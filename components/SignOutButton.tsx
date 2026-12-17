"use client";

import { signOut } from "next-auth/react";
import { LogOut } from "lucide-react";

export function SignOutButton() {
  return (
    <button
      type="button"
      onClick={() => signOut({ callbackUrl: "/login" })}
      aria-label="Sign out"
      title="Sign out"
      className="w-10 h-10 rounded-full bg-secondary border border-border text-secondary-foreground flex items-center justify-center hover:bg-muted transition-colors group"
    >
      <LogOut size={16} className="group-hover:text-primary transition-colors" aria-hidden="true" />
    </button>
  );
}
