import { z } from "zod"

// Zentrale, verständliche Fehlermeldungen für alle Schemas (statt der englischen Standardtexte von zod).
// Hier steht der Text an einer Stelle, damit er später übersetzt werden kann.
export const messages = {
  required: "Please fill in this field",
  tooShort: (n: number) => `Please enter at least ${n} character${n === 1 ? "" : "s"}`,
  tooLong: (n: number) => `Please use at most ${n} characters`,
  invalidChoice: "Please choose one of the available options",
  invalidEmail: "Please enter a valid email address",
}

z.config({
  customError: (issue) => {
    if (issue.code === "invalid_type") return messages.required
    if (issue.code === "too_small" && issue.origin === "string") return messages.tooShort(Number(issue.minimum))
    if (issue.code === "too_big" && issue.origin === "string") return messages.tooLong(Number(issue.maximum))
    if (issue.code === "invalid_value") return messages.invalidChoice
    if (issue.code === "invalid_format" && issue.format === "email") return messages.invalidEmail
    return undefined // alle anderen Fälle: Standardtext
  },
})
