import { Prisma, PrismaClient } from "@prisma/client"
import crypto from "node:crypto"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"

/**
 * Konsistente Sicherung und Wiederherstellung der SQLite-Datenbank.
 *
 * - Sicherung per `VACUUM INTO`: liefert auch bei laufender App einen in sich stimmigen Stand
 *   (ein blosses Kopieren der Datei könnte mitten in einer Schreiboperation geschehen).
 * - Der Zielpfad wird nie aus Benutzereingaben gebaut: fester Ordner plus selbst erzeugter Dateiname.
 *   Er wird zusätzlich als gebundener Parameter übergeben, nie in den SQL-Text eingesetzt.
 */

// Der Projektstamm ergibt sich aus dem Ort dieser Datei (lib/), nicht aus dem aktuellen Arbeitsordner.
const PROJECT_ROOT = path.resolve(__dirname, "..")
/** Prisma löst relative `file:`-Pfade relativ zum Ordner der schema.prisma auf. */
export const SCHEMA_DIR = path.join(PROJECT_ROOT, "prisma")
export const DEFAULT_BACKUP_DIR = path.join(PROJECT_ROOT, "backups")

export const BACKUP_PREFIX = "servicedesk-"
/** Nur Dateien mit genau diesem Namen gelten als eigene Sicherung (und dürfen von der Aufbewahrung gelöscht werden). */
export const BACKUP_NAME_PATTERN = /^servicedesk-\d{8}-\d{6}\.db$/
export const DEFAULT_KEEP = 14

/** Tabellen, deren Zeilen für den Vergleich gezählt werden (feste Liste, nie von aussen). */
export const COUNTED_TABLES = ["User", "Ticket", "Comment", "AuditLog", "TimeEntry"] as const
export type CountedTable = (typeof COUNTED_TABLES)[number]
/** `null` heisst: Tabelle existiert in dieser Datenbank nicht (wird übersprungen). */
export type TableCounts = Record<CountedTable, number | null>

const SQLITE_HEADER = "SQLite format 3\0"
const SIDECAR_SUFFIXES = ["-wal", "-shm", "-journal"] as const

/** Fehler mit Meldung für Menschen (Deutsch); die Skripte geben nur die Meldung aus, keinen Stacktrace. */
export class BackupError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options)
    this.name = "BackupError"
  }
}

// ---------------------------------------------------------------------------------------------
// Pfade und Namen
// ---------------------------------------------------------------------------------------------

/**
 * Liest eine `DATABASE_URL` der Form `file:...` und liefert den absoluten Pfad der Datenbankdatei.
 * Relative Pfade gelten (wie bei Prisma) relativ zum Ordner `prisma/`.
 * Die URL selbst kommt nie in die Fehlermeldung (bei anderen Datenbanken könnte sie Zugangsdaten enthalten).
 */
export function resolveDatabaseFile(databaseUrl: string | undefined, schemaDir: string = SCHEMA_DIR): string {
  const url = databaseUrl?.trim()
  if (!url) {
    throw new BackupError(
      "DATABASE_URL ist nicht gesetzt. Die Skripte lesen keine .env-Datei; die Variable muss in der Umgebung stehen (siehe docs/BACKUP.md).",
    )
  }
  if (!url.startsWith("file:")) {
    throw new BackupError("DATABASE_URL zeigt nicht auf eine SQLite-Datei (erwartet wird die Form file:...).")
  }

  let rest = url.slice("file:".length).split(/[?#]/, 1)[0]
  if (rest.startsWith("//")) rest = rest.slice(2) // file:///...
  if (/^\/[A-Za-z]:[\\/]/.test(rest)) rest = rest.slice(1) // file:///C:/... -> C:/...
  if (!rest || rest === ":memory:") {
    throw new BackupError("DATABASE_URL zeigt auf keine Datei (leer oder In-Memory-Datenbank), die sich sichern liesse.")
  }
  if (rest.includes("\0")) throw new BackupError("DATABASE_URL enthält ein ungültiges Zeichen.")

  return path.isAbsolute(rest) ? path.normalize(rest) : path.resolve(schemaDir, rest)
}

/** Zeitstempel in UTC, z. B. `20261218-101530`. UTC, damit die Reihenfolge der Namen auch bei Zeitumstellung stimmt. */
function formatTimestamp(date: Date): string {
  return date.toISOString().slice(0, 19).replace(/[-:]/g, "").replace("T", "-")
}

/** Ein freier Pfad mit Zeitstempel. Bei Kollision (gleiche Sekunde) wird sekundenweise weitergezählt. */
function uniqueTimestampedPath(build: (stamp: string) => string, now: Date): string {
  for (let offset = 0; offset < 300; offset++) {
    const candidate = build(formatTimestamp(new Date(now.getTime() + offset * 1000)))
    if (!fs.existsSync(candidate)) return candidate
  }
  throw new BackupError("Kein freier Dateiname gefunden (zu viele Dateien in kurzer Zeit).")
}

function canonicalPath(file: string): string {
  try {
    return fs.realpathSync(file)
  } catch {
    return path.resolve(file)
  }
}

function isSamePath(a: string, b: string): boolean {
  const [x, y] = [canonicalPath(a), canonicalPath(b)]
  return process.platform === "win32" ? x.toLowerCase() === y.toLowerCase() : x === y
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

/** Kurze, unbedenkliche Ursache für Meldungen: keine Stacktraces, keine URLs mit möglichen Zugangsdaten. */
function summarizeError(error: unknown): string {
  if (error instanceof BackupError) return error.message
  const raw = error instanceof Error ? error.message : String(error)
  // Prisma-Fehler beginnen mit Aufrufdetails; die eigentliche Ursache steht in der letzten Zeile.
  const lastLine = raw.split("\n").map((line) => line.trim()).filter(Boolean).pop() ?? "unbekannter Fehler"
  return lastLine.replace(/\b[a-z][a-z0-9+.-]*:\/\/\S+/gi, "[URL entfernt]").slice(0, 300)
}

/** Meldung für die Konsole der Skripte. */
export function describeError(error: unknown): string {
  return error instanceof BackupError ? error.message : `Unerwarteter Fehler: ${summarizeError(error)}`
}

// ---------------------------------------------------------------------------------------------
// Datenbankzugriff
// ---------------------------------------------------------------------------------------------

/** Prisma-URL aus einem Dateipfad. Zeichen, die Prisma als URL-Syntax lesen würde, werden abgelehnt. */
function toDatasourceUrl(file: string, readOnly: boolean): string {
  if (/[?#\0]/.test(file)) {
    throw new BackupError(`Der Dateipfad enthält ein unzulässiges Zeichen (?, # oder Nullbyte): ${file}`)
  }
  const url = `file:${file.replace(/\\/g, "/")}`
  // Eine einzige Verbindung, damit `PRAGMA query_only` für alle folgenden Abfragen gilt.
  return readOnly ? `${url}?connection_limit=1` : url
}

/**
 * Führt `fn` mit einer eigenen Prisma-Verbindung auf genau diese Datei aus und schliesst sie danach.
 * `readOnly` sperrt Schreibzugriffe auf der Verbindung (`mode=ro` in der URL wird von Prisma nicht beachtet).
 * Wichtig: Existiert die Datei nicht, würde Prisma eine leere Datenbank anlegen. Darum vorher `assertSqliteFile`.
 */
async function withClient<T>(file: string, readOnly: boolean, fn: (client: PrismaClient) => Promise<T>): Promise<T> {
  const client = new PrismaClient({ datasourceUrl: toDatasourceUrl(file, readOnly), errorFormat: "minimal", log: [] })
  try {
    if (readOnly) await client.$queryRawUnsafe("PRAGMA query_only = ON")
    return await fn(client)
  } finally {
    await client.$disconnect()
  }
}

/** Prüft, dass die Datei existiert und mit dem SQLite-Kopf beginnt. Öffnet sie nie mit Prisma (das würde sie ggf. anlegen). */
function assertSqliteFile(file: string, label: string): void {
  let stat: fs.Stats
  try {
    stat = fs.statSync(file)
  } catch {
    throw new BackupError(`${label} nicht gefunden: ${file}`)
  }
  if (!stat.isFile()) throw new BackupError(`${label} ist keine Datei: ${file}`)

  const header = Buffer.alloc(SQLITE_HEADER.length)
  const fd = fs.openSync(file, "r")
  let bytesRead = 0
  try {
    bytesRead = fs.readSync(fd, header, 0, header.length, 0)
  } finally {
    fs.closeSync(fd)
  }
  if (bytesRead < header.length || header.toString("latin1") !== SQLITE_HEADER) {
    throw new BackupError(`${label} ist keine gültige SQLite-Datei oder beschädigt: ${file}`)
  }
}

async function countRows(client: PrismaClient): Promise<TableCounts> {
  const tables = await client.$queryRaw<{ name: string }[]>`SELECT name FROM sqlite_master WHERE type = 'table'`
  const existing = new Set(tables.map((row) => row.name))
  const counts = {} as TableCounts
  for (const table of COUNTED_TABLES) {
    if (!existing.has(table)) {
      counts[table] = null
      continue
    }
    // Der Tabellenname stammt aus der festen Liste oben, nie von aussen: darum darf er in den SQL-Text.
    const rows = await client.$queryRaw<{ n: bigint | number }[]>(
      Prisma.sql`SELECT COUNT(*) AS n FROM ${Prisma.raw(`"${table}"`)}`,
    )
    counts[table] = Number(rows[0].n)
  }
  return counts
}

/** Öffnet die Datei schreibgeschützt, führt `PRAGMA integrity_check` aus und zählt die Zeilen. */
async function inspectDatabase(file: string, label: string): Promise<{ counts: TableCounts }> {
  assertSqliteFile(file, label)
  try {
    return await withClient(file, true, async (client) => {
      const rows = await client.$queryRaw<{ integrity_check: string }[]>`PRAGMA integrity_check`
      const messages = rows.map((row) => row.integrity_check)
      if (messages.length !== 1 || messages[0] !== "ok") {
        throw new BackupError(`${label} ist beschädigt (integrity_check: ${messages.slice(0, 3).join("; ")}): ${file}`)
      }
      return { counts: await countRows(client) }
    })
  } catch (error) {
    if (error instanceof BackupError) throw error
    throw new BackupError(`${label} ist beschädigt oder nicht lesbar: ${file}`, { cause: error })
  }
}

// ---------------------------------------------------------------------------------------------
// Sicherung
// ---------------------------------------------------------------------------------------------

export interface CreateBackupOptions {
  /** Absoluter Pfad der zu sichernden Datenbank (siehe `resolveDatabaseFile`). */
  databaseFile: string
  /** Zielordner. Standard: `backups/` im Projektstamm. Nur zum Überschreiben für Tests gedacht. */
  backupDir?: string
  /** Anzahl der Sicherungen, die behalten werden. Standard: 14. */
  keep?: number
  /** Zeitpunkt für den Dateinamen (nur für Tests). Der Dateiname selbst ist nie wählbar. */
  now?: Date
}

export interface CreateBackupResult {
  file: string
  sizeBytes: number
  /** Von der Aufbewahrung gelöschte ältere Sicherungen. */
  removed: string[]
}

export async function createBackup(options: CreateBackupOptions): Promise<CreateBackupResult> {
  const source = path.resolve(options.databaseFile)
  const backupDir = path.resolve(options.backupDir ?? DEFAULT_BACKUP_DIR)
  const keep = options.keep ?? DEFAULT_KEEP
  if (!Number.isInteger(keep) || keep < 1) throw new BackupError("Die Aufbewahrung muss mindestens 1 Sicherung behalten.")

  assertSqliteFile(source, "Datenbankdatei")
  fs.mkdirSync(backupDir, { recursive: true, mode: 0o700 })

  // Dateiname nur aus dem Zeitstempel. Erst in eine Zwischendatei schreiben und dann umbenennen,
  // damit eine abgebrochene Sicherung nie wie eine fertige aussieht.
  const target = uniqueTimestampedPath((stamp) => path.join(backupDir, `${BACKUP_PREFIX}${stamp}.db`), options.now ?? new Date())
  const partial = `${target}.partial`
  fs.rmSync(partial, { force: true })
  try {
    // ${partial} wird als gebundener Parameter übergeben (SQLite erlaubt für INTO einen beliebigen Ausdruck).
    await withClient(source, false, (client) => client.$executeRaw`VACUUM INTO ${partial}`)
    fs.renameSync(partial, target)
  } catch (error) {
    fs.rmSync(partial, { force: true })
    throw new BackupError(`Sicherung fehlgeschlagen: ${summarizeError(error)}`, { cause: error })
  }
  try {
    fs.chmodSync(target, 0o600) // Die Sicherung enthält alle Daten: nur für den Besitzer lesbar (unter Windows ohne Wirkung).
  } catch {
    // Dateisysteme ohne Rechte (z. B. FAT) kennen das nicht; die Sicherung selbst ist gültig.
  }

  let removed: string[]
  try {
    removed = applyRetention({ backupDir, keep, protect: target })
  } catch (error) {
    throw new BackupError(
      `Sicherung erstellt (${target}), aber das Aufräumen alter Sicherungen ist fehlgeschlagen: ${summarizeError(error)}`,
      { cause: error },
    )
  }
  return { file: target, sizeBytes: fs.statSync(target).size, removed }
}

/**
 * Behält die `keep` neuesten Sicherungen im Ordner und löscht ältere.
 * Angefasst werden ausschliesslich normale Dateien, deren Name genau dem eigenen Muster entspricht.
 */
export function applyRetention(options: { backupDir: string; keep: number; protect?: string }): string[] {
  const { backupDir, keep, protect } = options
  if (!fs.existsSync(backupDir)) return []

  const names = fs
    .readdirSync(backupDir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && BACKUP_NAME_PATTERN.test(entry.name))
    .map((entry) => entry.name)
    .sort() // Zeitstempel fester Länge: alphabetisch = zeitlich
    .reverse() // neueste zuerst

  const removed: string[] = []
  for (const name of names.slice(keep)) {
    const file = path.join(backupDir, name)
    if (protect && isSamePath(file, protect)) continue
    fs.rmSync(file)
    removed.push(file)
  }
  return removed
}

// ---------------------------------------------------------------------------------------------
// Prüfung
// ---------------------------------------------------------------------------------------------

export interface VerifyBackupResult {
  file: string
  sizeBytes: number
  integrity: "ok"
  counts: TableCounts
}

/** Wirft einen BackupError, wenn die Sicherung fehlt, beschädigt ist oder `integrity_check` nicht "ok" liefert. */
export async function verifyBackup(options: { backupFile: string }): Promise<VerifyBackupResult> {
  const file = path.resolve(options.backupFile)
  const { counts } = await inspectDatabase(file, "Sicherung")
  return { file, sizeBytes: fs.statSync(file).size, integrity: "ok", counts }
}

// ---------------------------------------------------------------------------------------------
// Wiederherstellung
// ---------------------------------------------------------------------------------------------

export interface RestoreBackupOptions {
  backupFile: string
  /** Absoluter Pfad der Datenbank, die ersetzt wird. */
  databaseFile: string
  /** Zeitpunkt für den Namen der Sicherheitskopie (nur für Tests). */
  now?: Date
}

export interface RestoreBackupResult {
  databaseFile: string
  /** Kopie der vorherigen Datenbank, `null` wenn es keine gab. */
  safetyCopy: string | null
  counts: TableCounts
}

/**
 * Ersetzt die Datenbankdatei durch die Sicherung. Die App muss vorher gestoppt sein.
 * Reihenfolge: Sicherung prüfen -> Sicherheitskopie des Bestands -> Kopie neben das Ziel -> veraltete
 * -wal/-shm/-journal löschen -> umbenennen. Die Zwischendatei liegt im selben Ordner, damit das Umbenennen
 * atomar ist. Die Hilfsdateien werden VOR dem Umbenennen gelöscht: ein altes -wal neben einer neuen
 * Hauptdatei würde von SQLite auf die falsche Datenbank angewendet.
 */
export async function restoreBackup(options: RestoreBackupOptions): Promise<RestoreBackupResult> {
  const backup = path.resolve(options.backupFile)
  const target = path.resolve(options.databaseFile)
  if (isSamePath(backup, target)) throw new BackupError("Die Sicherung und die Zieldatenbank sind dieselbe Datei.")

  await verifyBackup({ backupFile: backup }) // fehlend oder beschädigt: Abbruch, bevor irgendetwas verändert wird

  fs.mkdirSync(path.dirname(target), { recursive: true })

  let safetyCopy: string | null = null
  if (fs.existsSync(target)) {
    const { dir, name } = path.parse(target)
    safetyCopy = uniqueTimestampedPath((stamp) => path.join(dir, `${name}.vor-restore-${stamp}.db`), options.now ?? new Date())
    // Hauptdatei samt vorhandener Hilfsdateien: nur so bleibt auch ein noch nicht übernommener WAL-Stand erhalten.
    fs.copyFileSync(target, safetyCopy, fs.constants.COPYFILE_EXCL)
    for (const suffix of SIDECAR_SUFFIXES) {
      if (fs.existsSync(target + suffix)) fs.copyFileSync(target + suffix, safetyCopy + suffix, fs.constants.COPYFILE_EXCL)
    }
  }

  const temp = path.join(path.dirname(target), `.${path.basename(target)}.restore-${crypto.randomBytes(6).toString("hex")}.tmp`)
  try {
    fs.copyFileSync(backup, temp, fs.constants.COPYFILE_EXCL)
    for (const suffix of SIDECAR_SUFFIXES) fs.rmSync(target + suffix, { force: true })
    fs.renameSync(temp, target)
  } catch (error) {
    fs.rmSync(temp, { force: true })
    const hint = safetyCopy ? ` Der bisherige Stand liegt als Kopie vor: ${safetyCopy}` : ""
    throw new BackupError(
      `Wiederherstellung fehlgeschlagen: ${summarizeError(error)}. Läuft die App noch? Sie muss vor dem Restore gestoppt sein.${hint}`,
      { cause: error },
    )
  }

  const { counts } = await inspectDatabase(target, "Wiederhergestellte Datenbank")
  return { databaseFile: target, safetyCopy, counts }
}

// ---------------------------------------------------------------------------------------------
// Wiederherstellungstest
// ---------------------------------------------------------------------------------------------

/** Namen der Tabellen, deren Zeilenzahl in `a` und `b` nicht übereinstimmt. */
export function diffCounts(a: TableCounts, b: TableCounts): CountedTable[] {
  return COUNTED_TABLES.filter((table) => a[table] !== b[table])
}

export interface RestoreTestResult {
  ok: boolean
  /** Zählung der Quelle vor der Sicherung. */
  original: TableCounts
  /** Zählung der Quelle nach der Rückspielung (weicht ab, wenn die App währenddessen geschrieben hat). */
  originalAfter: TableCounts
  restored: TableCounts
  /** Tabellen, die zwischen Original und Rückspielung abweichen (leer bei Erfolg). */
  mismatches: CountedTable[]
  /** Die Quelle hat sich während des Tests verändert (eine Abweichung ist dann evtl. nur ein Zeitproblem). */
  sourceChangedDuringTest: boolean
  backupSizeBytes: number
}

/**
 * Wiederherstellungstest: sichert die Datenbank in ein temporäres Verzeichnis, spielt die Sicherung in eine
 * temporäre Datenbankdatei zurück und vergleicht die Zeilenzahlen. Die Quelle wird nur gelesen. Die
 * temporären Dateien werden immer gelöscht.
 *
 * Läuft die App währenddessen, kann sich die Quelle ändern: Die Rückspielung gilt als gleich, wenn sie
 * zur Zählung vor oder nach dem Test passt (die Sicherung entstand dazwischen).
 */
export async function runRestoreTest(options: { databaseFile: string; tempRoot?: string }): Promise<RestoreTestResult> {
  const source = path.resolve(options.databaseFile)
  const workDir = fs.mkdtempSync(path.join(options.tempRoot ?? os.tmpdir(), "servicedesk-restore-test-"))
  try {
    const { counts: original } = await inspectDatabase(source, "Datenbankdatei")
    const backup = await createBackup({ databaseFile: source, backupDir: workDir })
    const restoredFile = path.join(workDir, "restored.db")
    const { counts: restored } = await restoreBackup({ backupFile: backup.file, databaseFile: restoredFile })
    const { counts: originalAfter } = await inspectDatabase(source, "Datenbankdatei")

    const matchesBefore = diffCounts(restored, original).length === 0
    const matchesAfter = diffCounts(restored, originalAfter).length === 0
    return {
      ok: matchesBefore || matchesAfter,
      original,
      originalAfter,
      restored,
      mismatches: matchesBefore || matchesAfter ? [] : diffCounts(restored, originalAfter),
      sourceChangedDuringTest: diffCounts(original, originalAfter).length > 0,
      backupSizeBytes: backup.sizeBytes,
    }
  } finally {
    fs.rmSync(workDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
  }
}

/** Trägt den bestandenen Wiederherstellungstest ins Prüfprotokoll der Quelldatenbank ein (ohne Benutzer). */
export async function recordRestoreVerified(options: { databaseFile: string; counts: TableCounts }): Promise<void> {
  const file = path.resolve(options.databaseFile)
  assertSqliteFile(file, "Datenbankdatei")
  try {
    await withClient(file, false, (client) =>
      client.auditLog.create({
        data: {
          action: "backup.restore_verified",
          entity: "system",
          entityId: "backup",
          details: JSON.stringify({ counts: options.counts }),
        },
      }),
    )
  } catch (error) {
    throw new BackupError(`Eintrag ins Prüfprotokoll fehlgeschlagen: ${summarizeError(error)}`, { cause: error })
  }
}
