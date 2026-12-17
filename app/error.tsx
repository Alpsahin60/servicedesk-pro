"use client";

export default function ErrorPage({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="min-h-screen bg-background px-4">
      <div className="max-w-md mx-auto mt-16 bg-card border border-border rounded-2xl p-8 text-center shadow-sm">
        <h1 className="text-2xl font-bold text-foreground mb-2">Something went wrong</h1>
        <p className="text-muted-foreground mb-6">The page could not be shown. Your data has not been changed. Please try again.</p>
        <button type="button" onClick={reset} className="bg-primary hover:bg-primary/90 text-white px-5 py-2.5 rounded-xl font-medium">
          Try again
        </button>
      </div>
    </div>
  );
}
