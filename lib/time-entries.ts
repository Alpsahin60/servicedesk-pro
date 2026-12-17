import { z } from "zod"
import "@/lib/zod-messages"

export const MAX_MINUTES_PER_ENTRY = 24 * 60

// Eingabe kommt aus einem Formular (nur Texte): Zahl und Kontrollkästchen werden hier sauber umgewandelt.
export const timeEntrySchema = z.object({
  minutes: z.coerce.number({ error: "Please enter the minutes as a number" })
    .int("Please enter whole minutes")
    .min(1, "At least 1 minute")
    .max(MAX_MINUTES_PER_ENTRY, `At most ${MAX_MINUTES_PER_ENTRY} minutes per entry`),
  note: z.string().trim().min(3).max(300),
  billable: z.enum(["on", "off"]).default("off").transform((v) => v === "on"),
})

export const formatMinutes = (minutes: number) => {
  const h = Math.floor(minutes / 60)
  const m = minutes % 60
  return h ? `${h} h ${m ? `${m} min` : ""}`.trim() : `${m} min`
}
