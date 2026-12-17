"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Bell } from "lucide-react";
import { SignOutButton } from "./SignOutButton";

type Item = { href: string; label: string; exact?: boolean; excludePrefix?: string };

export function AppNav({ items, userLabel, role, unread }: { items: Item[]; userLabel: string; role: string; unread: number }) {
  const pathname = usePathname();
  const active = (item: Item) => {
    if (item.excludePrefix && pathname.startsWith(item.excludePrefix)) return false;
    return item.exact ? pathname === item.href : pathname === item.href || pathname.startsWith(item.href + "/");
  };

  return (
    <header className="border-b border-border bg-card/60 backdrop-blur sticky top-0 z-20">
      <div className="max-w-6xl mx-auto px-4 sm:px-8 py-3 flex flex-wrap items-center gap-x-6 gap-y-2">
        <Link href="/" className="font-bold text-foreground tracking-tight">
          ServiceDesk <span className="text-link font-normal">Pro</span>
        </Link>
        <nav aria-label="Main" className="flex flex-wrap items-center gap-1 order-3 sm:order-none w-full sm:w-auto">
          {items.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              aria-current={active(item) ? "page" : undefined}
              className={`px-3 py-1.5 rounded-lg text-sm font-medium transition-colors ${
                active(item) ? "bg-primary/15 text-link" : "text-muted-foreground hover:text-foreground hover:bg-muted"
              }`}
            >
              {item.label}
            </Link>
          ))}
        </nav>
        <div className="ml-auto flex items-center gap-3">
          <Link href="/notifications" aria-label={unread ? `Notifications, ${unread} unread` : "Notifications"} className="relative text-muted-foreground hover:text-foreground p-2 rounded-lg hover:bg-muted">
            <Bell size={18} aria-hidden="true" />
            {unread > 0 && (
              <span className="absolute -top-0.5 -right-0.5 min-w-4 h-4 px-1 rounded-full bg-red-500 text-white text-[10px] font-bold flex items-center justify-center">
                {unread > 9 ? "9+" : unread}
              </span>
            )}
          </Link>
          <div className="text-right leading-tight hidden sm:block">
            <p className="text-sm font-medium text-foreground">{userLabel}</p>
            <p className="text-xs text-link font-semibold">{role}</p>
          </div>
          <SignOutButton />
        </div>
      </div>
    </header>
  );
}
