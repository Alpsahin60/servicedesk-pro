// Einfache Begrenzung fehlgeschlagener Versuche im Arbeitsspeicher.
// Hinweis: gilt pro Serverinstanz. Bei mehreren Instanzen wäre ein gemeinsamer Speicher (z. B. Redis) nötig.
type Bucket = { failures: number; resetAt: number };

const buckets = new Map<string, Bucket>();
const MAX_BUCKETS = 10_000;

export const LOGIN_MAX_FAILURES = 5;
export const LOGIN_WINDOW_MS = 15 * 60 * 1000;

function prune(now: number) {
  if (buckets.size < MAX_BUCKETS) return;
  for (const [key, bucket] of buckets) if (bucket.resetAt <= now) buckets.delete(key);
  // Notbremse gegen Speicherwachstum durch Angreifer mit vielen Schlüsseln.
  if (buckets.size >= MAX_BUCKETS) buckets.clear();
}

export function isBlocked(key: string, now = Date.now()): boolean {
  const bucket = buckets.get(key);
  if (!bucket) return false;
  if (bucket.resetAt <= now) {
    buckets.delete(key);
    return false;
  }
  return bucket.failures >= LOGIN_MAX_FAILURES;
}

export function recordFailure(key: string, now = Date.now()): void {
  prune(now);
  const bucket = buckets.get(key);
  if (!bucket || bucket.resetAt <= now) {
    buckets.set(key, { failures: 1, resetAt: now + LOGIN_WINDOW_MS });
  } else {
    bucket.failures += 1;
  }
}

export function resetFailures(key: string): void {
  buckets.delete(key);
}
