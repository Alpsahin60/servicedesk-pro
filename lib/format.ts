import { TIMEZONE } from "@/lib/sla"

// Einheitliche Anzeige in Schweizer Ortszeit, unabhängig von Server- und Browser-Einstellungen.
const dateTime = new Intl.DateTimeFormat("de-CH", { timeZone: TIMEZONE, dateStyle: "medium", timeStyle: "short" })
const date = new Intl.DateTimeFormat("de-CH", { timeZone: TIMEZONE, dateStyle: "medium" })

export const formatDateTime = (d: Date) => dateTime.format(d)
export const formatDate = (d: Date) => date.format(d)
