import bcrypt from "bcryptjs"
import { z } from "zod"

export const BCRYPT_COST = 12

// Länge schlägt Komplexität (NIST SP 800-63B): mindestens 12 Zeichen, nach oben begrenzt wegen bcrypt (72 Bytes).
export const newPasswordSchema = z
  .string()
  .min(12, "At least 12 characters")
  // bcrypt verarbeitet nur 72 Bytes (Umlaute und Emojis zählen mehrfach), sonst würde das Ende stillschweigend ignoriert.
  .refine((v) => Buffer.byteLength(v, "utf8") <= 72, "At most 72 bytes (fewer characters if you use umlauts or emojis)")

export const hashPassword = (plain: string) => bcrypt.hash(plain, BCRYPT_COST)
