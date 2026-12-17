import { COUNTED_TABLES, describeError, recordRestoreVerified, resolveDatabaseFile, runRestoreTest } from "../lib/backup"

// Wiederherstellungstest: sichert die Datenbank aus DATABASE_URL in ein temporäres Verzeichnis, spielt die
// Sicherung in eine temporäre Datenbank zurück und vergleicht die Zeilenzahlen. Nur bei Erfolg kommt ein
// Eintrag "backup.restore_verified" ins Prüfprotokoll der Quelldatenbank. Temporäre Dateien werden gelöscht.
async function main() {
  const databaseFile = resolveDatabaseFile(process.env.DATABASE_URL)
  const result = await runRestoreTest({ databaseFile })

  console.log("Tabelle      Original  Rückspielung")
  for (const table of COUNTED_TABLES) {
    const original = String(result.original[table] ?? "fehlt")
    const restored = String(result.restored[table] ?? "fehlt")
    console.log(`${table.padEnd(12)} ${original.padStart(8)}  ${restored.padStart(12)}`)
  }

  if (!result.ok) {
    console.error(`Wiederherstellungstest FEHLGESCHLAGEN: Abweichung bei ${result.mismatches.join(", ")}. Kein Eintrag ins Prüfprotokoll.`)
    if (result.sourceChangedDuringTest) {
      console.error("Hinweis: Die Datenbank wurde während des Tests verändert. Test in einer ruhigeren Zeit wiederholen.")
    }
    process.exitCode = 1
    return
  }

  await recordRestoreVerified({ databaseFile, counts: result.restored })
  console.log("Wiederherstellungstest bestanden. Eintrag im Prüfprotokoll: backup.restore_verified")
}

main().catch((error: unknown) => {
  console.error(`Fehler: ${describeError(error)}`)
  process.exitCode = 1
})
