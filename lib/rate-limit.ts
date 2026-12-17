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
  if (buckets.size < MAX_BUCKETS) return
  // Speicher voll (z. B. Flut mit Fantasie-Adressen): zuerst die Einträge mit den wenigsten Fehlversuchen verwerfen.
  // Gesperrte und fast gesperrte Konten bleiben so am längsten erhalten, die Sperre lässt sich nicht "wegspülen".
  const victims = [...buckets.entries()].sort((a, b) => a[1].failures - b[1].failures || a[1].resetAt - b[1].resetAt)
  for (const [key] of victims.slice(0, Math.ceil(MAX_BUCKETS * 0.1))) buckets.delete(key)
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

/**
 * Liest die Client-IP aus X-Forwarded-For hinter genau `hops` eigenen Reverse-Proxys.
 * Jeder Proxy hängt die Adresse seines Vorgängers hinten an; vorne stehen vom Client frei erfundene Werte.
 * Deshalb zählt der Eintrag von rechts, nicht der erste.
 */
export function clientIpFromForwarded(header: string | undefined, hops: number): string | undefined {
  if (!header || hops < 1) return undefined
  const parts = header.split(",").map((p) => p.trim()).filter(Boolean)
  return parts[parts.length - hops] || undefined
}

export function resetFailures(key: string): void {
  buckets.delete(key)
}
