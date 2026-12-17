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
  await tx.auditLog.create({
    data: { actorId, action, entity, entityId, details: JSON.stringify(details).slice(0, 2000) },
  })
}
