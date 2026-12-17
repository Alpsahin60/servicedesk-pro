import type { Prisma } from "@prisma/client"

export type Tx = Prisma.TransactionClient

/**
 * Schreibt einen Eintrag ins Prüfprotokoll (nur anfügen, nie ändern).
 * Keine Geheimnisse oder Passwörter in `details` ablegen.
 */
export async function audit(
  tx: Tx,
  actorId: string | null,
  action: string,
  entity: string,
  entityId: string,
  details: Record<string, unknown> = {},
) {
  // Einzelwerte kürzen statt den fertigen Text abzuschneiden: so bleibt das JSON immer gültig.
  const safe = Object.fromEntries(
    Object.entries(details).map(([k, v]) => [k, typeof v === "string" ? v.slice(0, 200) : v]),
  )
  await tx.auditLog.create({ data: { actorId, action, entity, entityId, details: JSON.stringify(safe) } })
}

/**
 * Wie audit(), schreibt aber höchstens einen gleichen Eintrag pro Minute (gleicher Benutzer, gleiche Aktion).
 * Gegen das Fluten des Protokolls durch wiederholte verweigerte Zugriffe.
 */
export async function auditThrottled(
  tx: Tx,
  actorId: string | null,
  action: string,
  entity: string,
  entityId: string,
  details: Record<string, unknown> = {},
) {
  const recent = await tx.auditLog.findFirst({
    where: { actorId, action, entity, entityId, createdAt: { gte: new Date(Date.now() - 60_000) } },
    select: { id: true },
  })
  if (!recent) await audit(tx, actorId, action, entity, entityId, details)
}
