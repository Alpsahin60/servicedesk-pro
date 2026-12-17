import { createBackup, describeError, formatBytes, resolveDatabaseFile } from "../lib/backup"

// Sichert die Datenbank aus DATABASE_URL nach backups/. Die Variable muss in der Umgebung stehen:
// dieses Skript liest keine .env-Dateien und gibt nie Werte aus der Umgebung aus (nur den SQLite-Pfad).
async function main() {
  const databaseFile = resolveDatabaseFile(process.env.DATABASE_URL)
  const result = await createBackup({ databaseFile })
  console.log(`Sicherung erstellt: ${result.file}`)
  console.log(`Grösse: ${formatBytes(result.sizeBytes)}`)
  if (result.removed.length > 0) {
    console.log(`Aufbewahrung: ${result.removed.length} ältere Sicherung(en) gelöscht.`)
  }
}

main().catch((error: unknown) => {
  console.error(`Fehler: ${describeError(error)}`)
  process.exitCode = 1
})
