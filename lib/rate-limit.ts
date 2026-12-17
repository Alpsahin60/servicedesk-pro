// Einfache Begrenzung fehlgeschlagener Versuche im Arbeitsspeicher.
// Hinweis: gilt pro Serverinstanz und wird beim Neustart zurückgesetzt.
// Bei mehreren Instanzen wäre ein gemeinsamer Speicher (z. B. Datenbank oder Redis) nötig.
type Bucket = { failures: number; resetAt: number }

const buckets = new Map<string, Bucket>()
const MAX_BUCKETS = 10_000

export const LOGIN_MAX_FAILURES = 5
// Pro IP höher: hinter einer gemeinsamen Firmen-IP (NAT) teilen sich viele Personen eine Adresse.
export const LOGIN_MAX_FAILURES_PER_IP = 20
export const LOGIN_WINDOW_MS = 15 * 60 * 1000

function prune(now: number) {
  if (buckets.size < MAX_BUCKETS) return
  for (const [key, bucket] of buckets) if (bucket.resetAt <= now) buckets.delete(key)
  // Notbremse gegen Speicherwachstum durch Angreifer mit vielen Schlüsseln.
  if (buckets.size >= MAX_BUCKETS) buckets.clear()
}

export function isBlocked(key: string, now = Date.now(), max = LOGIN_MAX_FAILURES): boolean {
  const bucket = buckets.get(key)
  if (!bucket) return false
  if (bucket.resetAt <= now) {
    buckets.delete(key)
    return false
  }
  return bucket.failures >= max
}

/** Zählt einen Fehlversuch und gibt die aktuelle Anzahl im Zeitfenster zurück. */
export function recordFailure(key: string, now = Date.now()): number {
  prune(now)
  const bucket = buckets.get(key)
  if (!bucket || bucket.resetAt <= now) {
    buckets.set(key, { failures: 1, resetAt: now + LOGIN_WINDOW_MS })
    return 1
  }
  bucket.failures += 1
  return bucket.failures
}

export function resetFailures(key: string): void {
  buckets.delete(key)
}
