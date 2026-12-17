import { createCipheriv, createDecipheriv, createHash, createHmac, hkdfSync, randomBytes, randomInt, timingSafeEqual } from "node:crypto"

// Zeitbasierte Einmalpasswörter nach RFC 6238 (HMAC-SHA1, 6 Stellen, 30 Sekunden), ohne externe Abhängigkeit.

const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"
export const TOTP_PERIOD_S = 30
export const TOTP_DIGITS = 6
const ISSUER = "ServiceDesk Pro"

export function base32Encode(bytes: Buffer): string {
  let bits = 0, value = 0, out = ""
  for (const byte of bytes) {
    value = (value << 8) | byte
    bits += 8
    while (bits >= 5) {
      out += B32[(value >>> (bits - 5)) & 31]
      bits -= 5
    }
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31]
  return out
}

export function base32Decode(text: string): Buffer {
  const clean = text.replace(/[\s=-]/g, "").toUpperCase()
  let bits = 0, value = 0
  const out: number[] = []
  for (const ch of clean) {
    const idx = B32.indexOf(ch)
    if (idx < 0) throw new Error("Invalid base32 character")
    value = (value << 5) | idx
    bits += 5
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255)
      bits -= 8
    }
  }
  return Buffer.from(out)
}

/** 160 Bit Zufall, wie in RFC 4226 empfohlen. */
export const generateSecret = () => base32Encode(randomBytes(20))

export function hotp(secret: string, counter: number, digits = TOTP_DIGITS): string {
  const buf = Buffer.alloc(8)
  buf.writeBigUInt64BE(BigInt(counter))
  const hmac = createHmac("sha1", base32Decode(secret)).update(buf).digest()
  const offset = hmac[hmac.length - 1] & 0x0f
  const code = ((hmac[offset] & 0x7f) << 24) | (hmac[offset + 1] << 16) | (hmac[offset + 2] << 8) | hmac[offset + 3]
  return String(code % 10 ** digits).padStart(digits, "0")
}

export const stepOf = (timeMs: number) => Math.floor(timeMs / 1000 / TOTP_PERIOD_S)

const safeEqual = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b))

/**
 * Prüft einen Code im Fenster ±1 Schritt (Uhrabweichung). Gibt den passenden Schritt zurück oder null.
 * Der Aufrufer muss sich den Schritt merken und nur grössere akzeptieren (Schutz vor Wiederverwendung).
 */
export function verifyTotp(secret: string, code: string, nowMs = Date.now(), window = 1): number | null {
  if (!/^\d{6}$/.test(code)) return null
  const current = stepOf(nowMs)
  let match: number | null = null
  // Alle Schritte prüfen, ohne beim ersten Treffer abzubrechen: gleichbleibende Laufzeit.
  for (let step = current - window; step <= current + window; step++) {
    if (safeEqual(hotp(secret, step), code)) match = step
  }
  return match
}

export const otpauthUri = (secret: string, account: string) =>
  `otpauth://totp/${encodeURIComponent(`${ISSUER}:${account}`)}?secret=${secret}&issuer=${encodeURIComponent(ISSUER)}&algorithm=SHA1&digits=${TOTP_DIGITS}&period=${TOTP_PERIOD_S}`

// --- Geheimnis verschlüsselt ablegen (AES-256-GCM, Schlüssel aus NEXTAUTH_SECRET abgeleitet) ---

function key(): Buffer {
  const base = process.env.NEXTAUTH_SECRET
  if (!base) throw new Error("NEXTAUTH_SECRET must be set to use two-factor authentication")
  return Buffer.from(hkdfSync("sha256", base, "servicedesk-pro", "totp-secret-v1", 32))
}

export function encryptSecret(secret: string): string {
  const iv = randomBytes(12)
  const cipher = createCipheriv("aes-256-gcm", key(), iv)
  const data = Buffer.concat([cipher.update(secret, "utf8"), cipher.final()])
  return ["v1", iv.toString("base64url"), cipher.getAuthTag().toString("base64url"), data.toString("base64url")].join(":")
}

export function decryptSecret(stored: string): string {
  const [version, iv, tag, data] = stored.split(":")
  if (version !== "v1" || !iv || !tag || !data) throw new Error("Unsupported secret format")
  const decipher = createDecipheriv("aes-256-gcm", key(), Buffer.from(iv, "base64url"))
  decipher.setAuthTag(Buffer.from(tag, "base64url"))
  return Buffer.concat([decipher.update(Buffer.from(data, "base64url")), decipher.final()]).toString("utf8")
}

// --- Wiederherstellungscodes: nur der Hash wird gespeichert ---

const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789" // ohne mehrdeutige Zeichen (0/O, 1/I)

export function generateRecoveryCodes(count = 8): string[] {
  return Array.from({ length: count }, () => {
    const raw = Array.from({ length: 10 }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join("")
    return `${raw.slice(0, 5)}-${raw.slice(5)}`
  })
}

/** Normalisiert die Eingabe (Gross-/Kleinschreibung, Bindestrich, Leerzeichen) und hasht sie. SHA-256 genügt bei 50 Bit Zufall. */
export const hashRecoveryCode = (code: string) =>
  createHash("sha256").update(code.replace(/[\s-]/g, "").toUpperCase()).digest("hex")
