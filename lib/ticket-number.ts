import type { Tx } from "@/lib/audit"

/** Nächste fortlaufende Ticketnummer. Läuft in der Transaktion des Anlegens; die Eindeutigkeit sichert die Datenbank. */
export async function nextTicketNumber(tx: Tx): Promise<number> {
  const last = await tx.ticket.aggregate({ _max: { number: true } })
  return (last._max.number ?? 0) + 1
}

/** Anzeige: T-0042. Ältere Tickets ohne Nummer zeigen ein Kürzel der internen ID. */
export function formatTicketNumber(ticket: { number: number | null; id: string }): string {
  return ticket.number ? `T-${String(ticket.number).padStart(4, "0")}` : `#${ticket.id.slice(0, 8)}`
}
