// Versand von E-Mails. Standard: nur protokollieren, nie senden. Es sind keine Zugangsdaten im Repository.
// Ein echter Versand wäre hier als weiterer Transport einzubauen (Zugangsdaten nur aus der Umgebung).
export async function sendMail(message: { subject: string }): Promise<void> {
  if (process.env.MAIL_TRANSPORT && process.env.MAIL_TRANSPORT !== "log") {
    throw new Error(`Unknown MAIL_TRANSPORT "${process.env.MAIL_TRANSPORT}". Only "log" is implemented.`)
  }
  // Nur der Betreff, nie Empfänger oder Inhalt: das Protokoll soll keine personenbezogenen Daten sammeln.
  if (process.env.NODE_ENV !== "test") console.info(`[mail:log-only] ${message.subject.slice(0, 120)}`)
}
