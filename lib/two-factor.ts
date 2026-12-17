import { prisma } from "@/lib/prisma"
import { audit } from "@/lib/audit"
import {
  decryptSecret, encryptSecret, generateRecoveryCodes, generateSecret, hashRecoveryCode, otpauthUri, verifyTotp,
} from "@/lib/totp"

/** Betriebseinstellung: Mitarbeiter (AGENT/ADMIN) müssen die Zwei-Faktor-Anmeldung einrichten. */
export const twoFactorRequiredFor = (role: string) => process.env.REQUIRE_2FA_STAFF === "1" && role !== "USER"

/** Schritt 1: Geheimnis erzeugen und verschlüsselt ablegen. Aktiv wird es erst nach Bestätigung mit einem gültigen Code. */
export async function startSetup(userId: string, account: string) {
  const secret = generateSecret()
  await prisma.user.update({ where: { id: userId }, data: { totpSecret: encryptSecret(secret), totpEnabled: false, totpLastStep: null } })
  return { secret, uri: otpauthUri(secret, account) }
}

/** Schritt 2: Code bestätigen, aktivieren und neue Wiederherstellungscodes erzeugen (einmalig im Klartext anzeigen). */
export async function confirmSetup(userId: string, code: string): Promise<string[] | null> {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { totpSecret: true, totpEnabled: true } })
  if (!user?.totpSecret || user.totpEnabled) return null
  const step = verifyTotp(decryptSecret(user.totpSecret), code)
  if (step === null) return null

  const codes = generateRecoveryCodes()
  await prisma.$transaction(async (tx) => {
    await tx.user.update({ where: { id: userId }, data: { totpEnabled: true, totpLastStep: step } })
    await tx.recoveryCode.deleteMany({ where: { userId } })
    await tx.recoveryCode.createMany({ data: codes.map((c) => ({ userId, codeHash: hashRecoveryCode(c) })) })
    await audit(tx, userId, "user.totp_enabled", "user", userId)
  })
  return codes
}

export async function disable(userId: string) {
  await prisma.$transaction(async (tx) => {
    await tx.user.update({ where: { id: userId }, data: { totpEnabled: false, totpSecret: null, totpLastStep: null } })
    await tx.recoveryCode.deleteMany({ where: { userId } })
    await audit(tx, userId, "user.totp_disabled", "user", userId)
  })
}

/**
 * Zweiter Faktor bei der Anmeldung: gültiger Code ODER unbenutzter Wiederherstellungscode.
 * Ein Code gilt nur einmal: der Zeitschritt muss grösser sein als der zuletzt benutzte, der Wiederherstellungscode
 * wird atomar entwertet (bei gleichzeitigen Anfragen gewinnt genau eine).
 */
export async function verifySecondFactor(user: { id: string; totpSecret: string | null; totpLastStep: number | null }, input: string): Promise<boolean> {
  const code = input.trim()
  if (user.totpSecret && /^\d{6}$/.test(code)) {
    const step = verifyTotp(decryptSecret(user.totpSecret), code)
    if (step === null) return false
    // Atomar: nur wenn der Schritt neu ist (Schutz vor Wiederverwendung eines abgefangenen Codes).
    const claimed = await prisma.user.updateMany({
      where: { id: user.id, OR: [{ totpLastStep: null }, { totpLastStep: { lt: step } }] },
      data: { totpLastStep: step },
    })
    return claimed.count === 1
  }
  if (!/^[A-Za-z0-9 -]{10,12}$/.test(code)) return false
  const used = await prisma.recoveryCode.updateMany({
    where: { userId: user.id, codeHash: hashRecoveryCode(code), usedAt: null },
    data: { usedAt: new Date() },
  })
  return used.count === 1
}
