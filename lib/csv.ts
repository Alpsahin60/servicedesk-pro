// CSV-Ausgabe nach RFC 4180, mit Schutz vor Formel-Injektion in Excel/LibreOffice (OWASP "CSV Injection").
const FORMULA_START = /^[=+\-@\t\r]/

export function csvCell(value: unknown): string {
  let text = value === null || value === undefined ? "" : value instanceof Date ? value.toISOString() : String(value)
  // Zellen, die mit einem Formelzeichen beginnen, mit ' entschärfen, damit sie als Text gelten.
  if (FORMULA_START.test(text)) text = `'${text}`
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

export function toCsv<T>(rows: T[], columns: { header: string; value: (row: T) => unknown }[]): string {
  const lines = [columns.map((c) => csvCell(c.header)).join(",")]
  for (const row of rows) lines.push(columns.map((c) => csvCell(c.value(row))).join(","))
  return lines.join("\r\n") + "\r\n"
}
