import { vi } from "vitest";

// Gemeinsame Mocks für alle Tests: Session steuerbar, Next-Laufzeitfunktionen ersetzt.
// Prisma und die Seiten/Actions selbst bleiben echt (echte SQLite-Testdatenbank).
vi.mock("next-auth", () => ({
  getServerSession: vi.fn(async () => (globalThis as { __testSession?: unknown }).__testSession ?? null),
}));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT:${url}`);
  },
  // Wie in Next.js: ein Fehler mit diesem Kennzeichen wird zur 404-Seite.
  notFound: () => {
    const error = new Error("NEXT_HTTP_ERROR_FALLBACK;404") as Error & { digest: string };
    error.digest = "NEXT_HTTP_ERROR_FALLBACK;404";
    throw error;
  },
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
