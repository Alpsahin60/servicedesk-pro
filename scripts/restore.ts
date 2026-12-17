import path from "node:path"
import { describeError, resolveDatabaseFile, restoreBackup } from "../lib/backup"

// Stellt die Datenbank aus DATABASE_URL aus einer Sicherung wieder her:
//   npm run restore -- backups/servicedesk-YYYYMMDD-HHMMSS.db --yes
// Die App muss vorher gestoppt sein. Ohne --yes wird nichts verändert.
async function main() {
  const args = process.argv.slice(2)
  const confirmed = args.includes("--yes")
  const unknownFlags = args.filter((arg) => arg.startsWith("--") && arg !== "--yes")
  const files = args.filter((arg) => !arg.startsWith("--"))

  if (unknownFlags.length > 0 || files.length !== 1) {
    console.error("Aufruf: npm run restore -- <Pfad zur Sicherung> --yes")
    process.exitCode = 1
    return
  }

  const databaseFile = resolveDatabaseFile(process.env.DATABASE_URL)
  const backupFile = path.resolve(files[0])

  if (!confirmed) {
    console.log("Es wurde nichts verändert. Die Wiederherstellung ersetzt die aktuelle Datenbank:")
    console.log(`  Sicherung: ${backupFile}`)
    console.log(`  Ziel:      ${databaseFile}`)
    console.log("Vorher die App stoppen. Der bisherige Stand wird als <name>.vor-restore-<Zeitstempel>.db neben das Ziel kopiert.")
    console.log("Zum Ausführen denselben Befehl mit dem Flag --yes wiederholen.")
    process.exitCode = 1
    return
  }

  const result = await restoreBackup({ backupFile, databaseFile })
  console.log(`Datenbank wiederhergestellt: ${result.databaseFile}`)
  console.log(`Sicherheitskopie des bisherigen Stands: ${result.safetyCopy ?? "keine (Zieldatei existierte nicht)"}`)
  for (const [table, count] of Object.entries(result.counts)) {
    console.log(`  ${table}: ${count ?? "Tabelle fehlt"}`)
  }
}

main().catch((error: unknown) => {
  console.error(`Fehler: ${describeError(error)}`)
  process.exitCode = 1
})
