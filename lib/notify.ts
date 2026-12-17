import type { Tx } from "@/lib/audit"
import { sendMail } from "@/lib/mailer"

/** Benachrichtigung in der App; zusätzlich geht der Betreff an den (standardmässig nur protokollierenden) Mailer. */
export async function notify(tx: Tx, userId: string, message: string, href?: string) {
  await tx.notification.create({ data: { userId, message: message.slice(0, 300), href } })
  await sendMail({ subject: message })
}
