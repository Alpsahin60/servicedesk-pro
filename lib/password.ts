import bcrypt from "bcryptjs"
import { z } from "zod"

export const BCRYPT_COST = 12

// Länge schlägt Komplexität (NIST SP 800-63B): mindestens 12 Zeichen, nach oben begrenzt wegen bcrypt (72 Bytes).
export const newPasswordSchema = z.string().min(12, "At least 12 characters").max(72, "At most 72 characters")

export const hashPassword = (plain: string) => bcrypt.hash(plain, BCRYPT_COST)
