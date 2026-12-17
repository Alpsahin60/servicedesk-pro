import Link from "next/link";
import { ArrowLeft } from "lucide-react";

/** Einheitlicher Seitenkopf: ein h1, optionaler Zurück-Link, Platz für Aktionen rechts. */
export function PageHeader({
  title,
  subtitle,
  back,
  actions,
}: {
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  back?: { href: string; label: string };
  actions?: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-4 mb-6">
      <div className="flex items-start gap-3 min-w-0">
        {back && (
          <Link href={back.href} aria-label={back.label} className="mt-1 text-muted-foreground hover:text-foreground transition-colors">
            <ArrowLeft size={20} aria-hidden="true" />
          </Link>
        )}
        <div className="min-w-0">
          <h1 className="text-2xl font-bold text-foreground break-words">{title}</h1>
          {subtitle && <p className="text-sm text-muted-foreground mt-1">{subtitle}</p>}
        </div>
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}
