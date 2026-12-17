import Link from "next/link";

// Ohne style-Attribute: die strenge Content-Security-Policy erlaubt keine Inline-Styles.
export function NotFoundCard({ title, text, href, linkLabel }: { title: string; text: string; href: string; linkLabel: string }) {
  return (
    <div className="max-w-md mx-auto mt-16 bg-card border border-border rounded-2xl p-8 text-center shadow-sm">
      <h1 className="text-2xl font-bold text-foreground mb-2">{title}</h1>
      <p className="text-muted-foreground mb-6">{text}</p>
      <Link href={href} className="inline-block bg-primary hover:bg-primary/90 text-white px-5 py-2.5 rounded-xl font-medium">
        {linkLabel}
      </Link>
    </div>
  );
}
