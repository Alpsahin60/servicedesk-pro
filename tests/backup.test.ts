import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { execSync, spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { PrismaClient } from "@prisma/client";
import {
  BACKUP_NAME_PATTERN,
  BackupError,
  DEFAULT_BACKUP_DIR,
  SCHEMA_DIR,
  applyRetention,
  createBackup,
  diffCounts,
  recordRestoreVerified,
  resolveDatabaseFile,
  restoreBackup,
  runRestoreTest,
  verifyBackup,
  type CreateBackupOptions,
  type TableCounts,
} from "@/lib/backup";

// prisma db push und die Skript-Aufrufe brauchen einige Sekunden.
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

// Diese Tests benutzen NIE die gemeinsame Test-Datenbank aus vitest.config.ts: eigene Dateien in einem
// eigenen Temp-Ordner (mit Leerzeichen im Namen, wie bei "Software Developer" im Projektpfad) und eigene
// Prisma-Verbindungen mit datasourceUrl.
const ROOT = path.resolve(__dirname, "..");
const TSX_CLI = path.join(ROOT, "node_modules", "tsx", "dist", "cli.mjs");
const EXPECTED: TableCounts = { User: 2, Ticket: 2, Comment: 3, AuditLog: 2, TimeEntry: 1 };

let workDir: string;
let sourceFile: string;

const urlFor = (file: string) => `file:${file.replace(/\\/g, "/")}`;

async function withDb<T>(file: string, fn: (db: PrismaClient) => Promise<T>): Promise<T> {
  const db = new PrismaClient({ datasourceUrl: urlFor(file), log: [] });
  try {
    return await fn(db);
  } finally {
    await db.$disconnect();
  }
}

const sha256 = (file: string) => crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");

/** Startet eines der Skripte (ohne Shell) mit eigener Umgebung. */
function runScript(script: string, args: string[], env: Record<string, string | undefined>) {
  const result = spawnSync(process.execPath, [TSX_CLI, path.join(ROOT, "scripts", script), ...args], {
    cwd: ROOT,
    encoding: "utf8",
    env: { ...process.env, ...env },
  });
  return { status: result.status, output: `${result.stdout}${result.stderr}` };
}

beforeAll(async () => {
  workDir = fs.mkdtempSync(path.join(os.tmpdir(), "sd backup test-"));
  sourceFile = path.join(workDir, "source.db");

  // Schema wie in tests/global-setup.ts, aber in eine eigene Datei.
  execSync("npx prisma db push --skip-generate", {
    stdio: "pipe",
    cwd: ROOT,
    env: { ...process.env, DATABASE_URL: urlFor(sourceFile) },
  });

  await withDb(sourceFile, async (db) => {
    const alice = await db.user.create({ data: { email: "backup-alice@example.test", role: "USER" } });
    const agent = await db.user.create({ data: { email: "backup-agent@example.test", role: "AGENT" } });
    const t1 = await db.ticket.create({ data: { title: "Bildschirm flackert (Größe 27 Zoll)", description: "Seit heute früh", creatorId: alice.id } });
    const t2 = await db.ticket.create({ data: { title: "Drucker offline", description: "Papierstau", creatorId: alice.id } });
    await db.comment.createMany({
      data: [
        { content: "Kabel geprüft", ticketId: t1.id, authorId: agent.id },
        { content: "Treiber neu installiert", ticketId: t1.id, authorId: agent.id },
        { content: "Gerät getauscht", ticketId: t2.id, authorId: agent.id },
      ],
    });
    await db.auditLog.createMany({
      data: [
        { action: "test.one", entity: "ticket", entityId: t1.id, actorId: agent.id },
        { action: "test.two", entity: "ticket", entityId: t2.id },
      ],
    });
    await db.timeEntry.create({ data: { ticketId: t1.id, userId: agent.id, minutes: 15, note: "Analyse" } });
  });
});

afterAll(() => {
  fs.rmSync(workDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

describe("resolveDatabaseFile", () => {
  it("löst relative Pfade relativ zum Ordner prisma/ auf (wie Prisma)", () => {
    expect(resolveDatabaseFile("file:./dev.db")).toBe(path.join(SCHEMA_DIR, "dev.db"));
    expect(resolveDatabaseFile("file:dev.db?connection_limit=1")).toBe(path.join(SCHEMA_DIR, "dev.db"));
    expect(resolveDatabaseFile("file:./data/app.db", path.join(workDir, "base"))).toBe(path.join(workDir, "base", "data", "app.db"));
  });

  it("übernimmt absolute Pfade, auch in der Form file://", () => {
    const absolute = path.join(workDir, "abs.db");
    const forward = absolute.replace(/\\/g, "/");
    expect(resolveDatabaseFile(urlFor(absolute))).toBe(path.normalize(absolute));
    expect(resolveDatabaseFile(process.platform === "win32" ? `file:///${forward}` : `file://${forward}`)).toBe(path.normalize(absolute));
  });

  it("lehnt fehlende und fremde URLs ab, ohne die URL auszugeben", () => {
    expect(() => resolveDatabaseFile(undefined)).toThrow(/nicht gesetzt/);
    expect(() => resolveDatabaseFile("  ")).toThrow(/nicht gesetzt/);
    expect(() => resolveDatabaseFile("file::memory:")).toThrow(BackupError);
    expect(() => resolveDatabaseFile("file:")).toThrow(BackupError);
    try {
      resolveDatabaseFile("postgresql://example-host.invalid/db");
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(BackupError);
      expect((error as Error).message).not.toContain("example-host.invalid");
    }
  });

  it("legt die Sicherungen im Projektordner backups/ ab", () => {
    expect(path.basename(DEFAULT_BACKUP_DIR)).toBe("backups");
    expect(fs.existsSync(path.join(path.dirname(DEFAULT_BACKUP_DIR), "package.json"))).toBe(true);
  });
});

describe("Sicherung und Wiederherstellung", () => {
  it("sichert konsistent und spielt Zählungen und Inhalt in eine zweite Datei zurück", async () => {
    const backupDir = path.join(workDir, "b-roundtrip");
    const backup = await createBackup({ databaseFile: sourceFile, backupDir });

    expect(path.dirname(backup.file)).toBe(backupDir);
    expect(path.basename(backup.file)).toMatch(BACKUP_NAME_PATTERN);
    expect(backup.sizeBytes).toBeGreaterThan(0);
    expect(fs.readdirSync(backupDir)).toEqual([path.basename(backup.file)]); // keine Zwischendatei übrig

    const verified = await verifyBackup({ backupFile: backup.file });
    expect(verified.integrity).toBe("ok");
    expect(verified.counts).toEqual(EXPECTED);

    const restoredFile = path.join(workDir, "restored 1.db");
    const restored = await restoreBackup({ backupFile: backup.file, databaseFile: restoredFile });
    expect(restored.safetyCopy).toBeNull();
    expect(restored.counts).toEqual(EXPECTED);

    const titles = await withDb(restoredFile, async (db) => (await db.ticket.findMany({ select: { title: true }, orderBy: { title: "asc" } })).map((t) => t.title));
    expect(titles).toEqual(["Bildschirm flackert (Größe 27 Zoll)", "Drucker offline"]);

    // Die Quelle bleibt unverändert.
    expect((await verifyBackup({ backupFile: sourceFile })).counts).toEqual(EXPECTED);
  });

  it("überspringt Tabellen, die in der Datenbank fehlen", async () => {
    const partial = path.join(workDir, "partial.db");
    await withDb(partial, async (db) => {
      await db.$executeRawUnsafe('CREATE TABLE "User" (id TEXT)');
      await db.$executeRawUnsafe(`INSERT INTO "User" VALUES ('a')`);
    });
    const { counts } = await verifyBackup({ backupFile: partial });
    expect(counts).toEqual({ User: 1, Ticket: null, Comment: null, AuditLog: null, TimeEntry: null });
  });

  it("lehnt eine beschädigte Sicherung ab und lässt die Zieldatenbank unverändert", async () => {
    const backup = await createBackup({ databaseFile: sourceFile, backupDir: path.join(workDir, "b-corrupt") });
    const target = path.join(workDir, "corrupt-target.db");
    await restoreBackup({ backupFile: backup.file, databaseFile: target });
    const targetHash = sha256(target);

    // 1) Zufallsbytes ohne SQLite-Kopf
    const garbage = path.join(workDir, "garbage.db");
    fs.writeFileSync(garbage, crypto.randomBytes(4096));
    // 2) gültiger Kopf, aber zerstörter Inhalt
    const damaged = path.join(workDir, "damaged.db");
    const bytes = fs.readFileSync(backup.file);
    crypto.randomFillSync(bytes, 100);
    fs.writeFileSync(damaged, bytes);
    // 3) leere Datei
    const empty = path.join(workDir, "empty.db");
    fs.writeFileSync(empty, "");

    const beforeBadFiles = fs.readdirSync(workDir).sort();
    for (const bad of [garbage, damaged, empty]) {
      await expect(verifyBackup({ backupFile: bad })).rejects.toBeInstanceOf(BackupError);
      await expect(restoreBackup({ backupFile: bad, databaseFile: target })).rejects.toBeInstanceOf(BackupError);
    }

    expect(sha256(target)).toBe(targetHash);
    expect(fs.readdirSync(workDir).sort()).toEqual(beforeBadFiles); // keine Sicherheitskopie, keine Zwischendatei
    expect(fs.readdirSync(workDir).filter((name) => name.includes("vor-restore"))).toEqual([]);
  });

  it("lehnt eine fehlende Sicherung bzw. fehlende Datenbank ab, ohne etwas anzulegen", async () => {
    const missingBackup = path.join(workDir, "gibt-es-nicht.db");
    const target = path.join(workDir, "missing-target.db");
    await expect(restoreBackup({ backupFile: missingBackup, databaseFile: target })).rejects.toThrow(/nicht gefunden/);
    await expect(verifyBackup({ backupFile: missingBackup })).rejects.toThrow(/nicht gefunden/);
    expect(fs.existsSync(target)).toBe(false);
    expect(fs.existsSync(missingBackup)).toBe(false); // Prisma würde beim blossen Öffnen eine leere Datenbank anlegen

    const backupDir = path.join(workDir, "b-missing");
    await expect(createBackup({ databaseFile: missingBackup, backupDir })).rejects.toThrow(/nicht gefunden/);
    expect(fs.existsSync(missingBackup)).toBe(false);
    expect(fs.existsSync(backupDir)).toBe(false);
  });

  it("verweigert den Restore, wenn Sicherung und Ziel dieselbe Datei sind", async () => {
    const backup = await createBackup({ databaseFile: sourceFile, backupDir: path.join(workDir, "b-same") });
    const before = sha256(backup.file);
    await expect(restoreBackup({ backupFile: backup.file, databaseFile: backup.file })).rejects.toThrow(/dieselbe Datei/);
    expect(sha256(backup.file)).toBe(before);
  });

  it("legt vor dem Restore eine Sicherheitskopie des bisherigen Standes an", async () => {
    const backup = await createBackup({ databaseFile: sourceFile, backupDir: path.join(workDir, "b-safety") });
    const target = path.join(workDir, "live.db");
    await restoreBackup({ backupFile: backup.file, databaseFile: target });
    // Der Bestand weicht von der Sicherung ab: ein Benutzer mehr.
    await withDb(target, (db) => db.user.create({ data: { email: "backup-extra@example.test", role: "USER" } }));

    const result = await restoreBackup({ backupFile: backup.file, databaseFile: target, now: new Date("2026-12-18T10:15:30Z") });

    expect(result.safetyCopy).toBe(path.join(workDir, "live.vor-restore-20261218-101530.db"));
    expect((await verifyBackup({ backupFile: result.safetyCopy! })).counts.User).toBe(3); // 2 aus der Sicherung + 1 zusätzlicher
    expect(result.counts).toEqual(EXPECTED);
    expect((await verifyBackup({ backupFile: target })).counts).toEqual(EXPECTED);
    // Keine Zwischendatei übrig.
    expect(fs.readdirSync(workDir).filter((name) => name.endsWith(".tmp"))).toEqual([]);
  });

  it("entfernt veraltete -wal/-shm/-journal-Dateien der Zieldatenbank", async () => {
    const backup = await createBackup({ databaseFile: sourceFile, backupDir: path.join(workDir, "b-sidecars") });
    const target = path.join(workDir, "stale.db");
    await restoreBackup({ backupFile: backup.file, databaseFile: target });
    for (const suffix of ["-wal", "-shm", "-journal"]) fs.writeFileSync(target + suffix, crypto.randomBytes(512));

    const result = await restoreBackup({ backupFile: backup.file, databaseFile: target });

    for (const suffix of ["-wal", "-shm", "-journal"]) expect(fs.existsSync(target + suffix)).toBe(false);
    expect(result.counts).toEqual(EXPECTED);
  });
});

describe("Aufbewahrung und Dateiname", () => {
  it("behält die 14 neuesten Sicherungen und löscht nur Dateien mit dem eigenen Muster", async () => {
    const dir = path.join(workDir, "retention");
    fs.mkdirSync(dir);
    const own = Array.from({ length: 16 }, (_, i) => `servicedesk-202001${String(i + 1).padStart(2, "0")}-000000.db`);
    for (const name of own) fs.writeFileSync(path.join(dir, name), "alt");
    const foreign = ["notizen.txt", "servicedesk-2019.db", "servicedesk-20190101-000000.db.bak", "servicedesk-20190101-000000.db.partial", "andere.db", "SERVICEDESK-20190101-000000.dbx"];
    for (const name of foreign) fs.writeFileSync(path.join(dir, name), "fremd");
    // Ein Ordner mit passendem Namen ist keine Sicherung und bleibt samt Inhalt bestehen.
    const lookalikeDir = path.join(dir, "servicedesk-20180101-000000.db");
    fs.mkdirSync(lookalikeDir);
    fs.writeFileSync(path.join(lookalikeDir, "inhalt.txt"), "bleibt");

    const result = await createBackup({ databaseFile: sourceFile, backupDir: dir, now: new Date("2026-12-18T10:15:30Z") });

    expect(path.basename(result.file)).toBe("servicedesk-20261218-101530.db");
    expect(result.removed.map((file) => path.basename(file)).sort()).toEqual(own.slice(0, 3));
    const remaining = fs.readdirSync(dir, { withFileTypes: true });
    const remainingOwn = remaining.filter((e) => e.isFile() && BACKUP_NAME_PATTERN.test(e.name)).map((e) => e.name);
    expect(remainingOwn).toHaveLength(14);
    expect(remainingOwn).toContain("servicedesk-20261218-101530.db");
    for (const name of own.slice(3)) expect(remainingOwn).toContain(name);
    for (const name of foreign) expect(fs.existsSync(path.join(dir, name))).toBe(true);
    expect(fs.readFileSync(path.join(lookalikeDir, "inhalt.txt"), "utf8")).toBe("bleibt");

    // Ein zweiter Lauf findet nichts mehr zu löschen.
    expect(applyRetention({ backupDir: dir, keep: 14 })).toEqual([]);
  });

  it("verlangt, dass mindestens eine Sicherung behalten wird", async () => {
    const dir = path.join(workDir, "b-keep0");
    await expect(createBackup({ databaseFile: sourceFile, backupDir: dir, keep: 0 })).rejects.toBeInstanceOf(BackupError);
    expect(fs.existsSync(dir)).toBe(false);
  });

  it("bestimmt den Dateinamen immer selbst und übergibt den Pfad nie als SQL-Text", async () => {
    // Ordnername mit Anführungszeichen und SQL-Text: ginge der Pfad in den SQL-Text, würde die Sicherung scheitern oder Schaden anrichten.
    const dir = path.join(workDir, "it's; DROP TABLE User; --");
    const hostile = { databaseFile: sourceFile, backupDir: dir, fileName: "../../evil.db", target: "evil.db", name: "x'; --" };
    const result = await createBackup(hostile as CreateBackupOptions);

    expect(path.dirname(result.file)).toBe(dir);
    expect(path.basename(result.file)).toMatch(BACKUP_NAME_PATTERN);
    expect(fs.readdirSync(dir)).toEqual([path.basename(result.file)]);
    expect(fs.existsSync(path.join(workDir, "evil.db"))).toBe(false);
    expect(fs.existsSync(path.join(dir, "evil.db"))).toBe(false);
    expect(fs.existsSync(path.resolve(dir, "..", "..", "evil.db"))).toBe(false);
    expect((await verifyBackup({ backupFile: result.file })).counts).toEqual(EXPECTED);
    expect((await verifyBackup({ backupFile: sourceFile })).counts).toEqual(EXPECTED); // User-Tabelle ist noch da
  });

  it("vergibt bei gleichem Zeitpunkt zwei verschiedene Namen", async () => {
    const dir = path.join(workDir, "b-collision");
    const now = new Date("2026-12-18T10:15:30Z");
    const first = await createBackup({ databaseFile: sourceFile, backupDir: dir, now });
    const second = await createBackup({ databaseFile: sourceFile, backupDir: dir, now });
    expect(first.file).not.toBe(second.file);
    expect(path.basename(first.file)).toBe("servicedesk-20261218-101530.db");
    expect(path.basename(second.file)).toBe("servicedesk-20261218-101531.db");
  });
});

describe("Wiederherstellungstest", () => {
  it("diffCounts nennt genau die abweichenden Tabellen", () => {
    expect(diffCounts(EXPECTED, EXPECTED)).toEqual([]);
    expect(diffCounts(EXPECTED, { ...EXPECTED, Comment: 2, TimeEntry: null })).toEqual(["Comment", "TimeEntry"]);
  });

  it("sichert, spielt zurück, vergleicht und räumt die temporären Dateien auf", async () => {
    // Eigener Arbeitsordner (statt os.tmpdir()), damit kein anderer Lauf dazwischenfunkt.
    const tempRoot = path.join(workDir, "restore-test-work");
    fs.mkdirSync(tempRoot);

    const result = await runRestoreTest({ databaseFile: sourceFile, tempRoot });

    expect(result.ok).toBe(true);
    expect(result.mismatches).toEqual([]);
    expect(result.original).toEqual(EXPECTED);
    expect(result.restored).toEqual(EXPECTED);
    expect(result.sourceChangedDuringTest).toBe(false);
    expect(fs.readdirSync(tempRoot)).toEqual([]);
  });

  it("schreibt den Eintrag backup.restore_verified ohne Benutzer ins Prüfprotokoll", async () => {
    const copy = path.join(workDir, "audit-copy.db");
    fs.copyFileSync(sourceFile, copy);
    await recordRestoreVerified({ databaseFile: copy, counts: EXPECTED });

    const entries = await withDb(copy, (db) => db.auditLog.findMany({ where: { action: "backup.restore_verified" } }));
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ entity: "system", entityId: "backup", actorId: null });
    expect(JSON.parse(entries[0].details)).toEqual({ counts: EXPECTED });
  });

  it("Skript backup:verify besteht und protokolliert den Test in der Quelldatenbank", async () => {
    const copy = path.join(workDir, "script-verify.db");
    fs.copyFileSync(sourceFile, copy);

    const run = runScript("verify-backup.ts", [], { DATABASE_URL: urlFor(copy) });

    expect(run.status).toBe(0);
    expect(run.output).toContain("bestanden");
    const entries = await withDb(copy, (db) => db.auditLog.findMany({ where: { action: "backup.restore_verified" } }));
    expect(entries).toHaveLength(1);
    expect(JSON.parse(entries[0].details)).toEqual({ counts: EXPECTED });
  });

  it("Skript restore verlangt --yes und verändert sonst nichts", async () => {
    const backup = await createBackup({ databaseFile: sourceFile, backupDir: path.join(workDir, "b-script") });
    const target = path.join(workDir, "script-restore.db");
    fs.writeFileSync(target, "kein Inhalt, der gesichert werden müsste");
    const hash = sha256(target);
    const env = { DATABASE_URL: urlFor(target) };

    const withoutFlag = runScript("restore.ts", [backup.file], env);
    expect(withoutFlag.status).toBe(1);
    expect(withoutFlag.output).toContain("--yes");
    expect(sha256(target)).toBe(hash);

    const withFlag = runScript("restore.ts", [backup.file, "--yes"], env);
    expect(withFlag.status).toBe(0);
    expect((await verifyBackup({ backupFile: target })).counts).toEqual(EXPECTED);
    expect(fs.readdirSync(workDir).some((name) => name.startsWith("script-restore.vor-restore-"))).toBe(true);

    const missing = runScript("restore.ts", [path.join(workDir, "gibt-es-nicht.db"), "--yes"], env);
    expect(missing.status).toBe(1);
    expect(missing.output).toContain("nicht gefunden");
    expect(missing.output).not.toMatch(/^\s+at /m); // kein Stacktrace
  });

  it("Skripte melden fehlende oder fremde DATABASE_URL knapp und geben keine Werte aus", () => {
    const unset = runScript("verify-backup.ts", [], { DATABASE_URL: undefined });
    expect(unset.status).toBe(1);
    expect(unset.output).toContain("DATABASE_URL");

    const foreign = runScript("verify-backup.ts", [], { DATABASE_URL: "postgresql://example-host.invalid/db" });
    expect(foreign.status).toBe(1);
    expect(foreign.output).not.toContain("example-host.invalid");
  });
});
