"use client";

// Letzte Rückfallebene, wenn das Layout selbst fehlschlägt. Ohne Inline-Styles (strenge CSP), deshalb nur Klassen.
export default function GlobalError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="en" className="dark">
      <body className="min-h-screen bg-background text-foreground flex items-center justify-center p-4">
        <div className="max-w-md text-center">
          <h1 className="text-2xl font-bold mb-2">Something went wrong</h1>
          <p className="mb-6">The application could not be loaded. Please try again.</p>
          <button type="button" onClick={reset} className="bg-primary text-white px-5 py-2.5 rounded-xl font-medium">
            Try again
          </button>
        </div>
      </body>
    </html>
  );
}
