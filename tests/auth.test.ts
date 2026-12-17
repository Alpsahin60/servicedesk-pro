import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";

// Jeder Fehlversuch macht einen echten bcrypt-Vergleich (Absicht: gleiche Antwortzeit), das braucht Zeit.
vi.setConfig({ testTimeout: 60_000 });
import bcrypt from "bcryptjs";
import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { authorizeCredentials } from "@/lib/auth";
import { LOGIN_MAX_FAILURES, LOGIN_MAX_FAILURES_PER_IP, isBlocked, recordFailure, resetFailures } from "@/lib/rate-limit";

const EMAIL = "login-test@example.test";
// Testpasswort pro Lauf erzeugen, nichts Festes im Code.
const PASSWORD = `pw-${randomUUID()}`;
const WRONG = `wrong-${randomUUID()}`;

beforeAll(async () => {
  await prisma.user.create({
    data: { email: EMAIL, name: "Login Test", role: "AGENT", password: bcrypt.hashSync(PASSWORD, 4) },
  });
});

afterAll(async () => {
  await prisma.$disconnect();
});

// Zähler zwischen den Tests zurücksetzen
beforeEach(() => {
  for (const key of [`login:email:${EMAIL}`, "login:ip:1.2.3.4", "login:email:nobody@example.test"]) {
    resetFailures(key);
  }
  for (let i = 0; i < LOGIN_MAX_FAILURES * 3; i++) resetFailures(`login:email:fremd${i}@example.test`);
});

describe("authorizeCredentials", () => {
  it("meldet mit korrekten Daten an und gibt kein Passwort-Hash zurück", async () => {
    const user = await authorizeCredentials({ email: EMAIL, password: PASSWORD });
    expect(user).toMatchObject({ email: EMAIL, role: "AGENT" });
    expect(user).not.toHaveProperty("password");
  });

  it("normalisiert die E-Mail (Gross-/Kleinschreibung, Leerzeichen)", async () => {
    expect(await authorizeCredentials({ email: `  ${EMAIL.toUpperCase()} `, password: PASSWORD })).not.toBeNull();
  });

  it("lehnt falsches Passwort und unbekannte E-Mail gleich ab", async () => {
    expect(await authorizeCredentials({ email: EMAIL, password: "falsch" })).toBeNull();
    expect(await authorizeCredentials({ email: "nobody@example.test", password: "x" })).toBeNull();
  });

  it("lehnt ungültige oder überlange Eingaben ab", async () => {
    expect(await authorizeCredentials(undefined)).toBeNull();
    expect(await authorizeCredentials({ email: "kein-email", password: "x" })).toBeNull();
    expect(await authorizeCredentials({ email: EMAIL, password: "a".repeat(5000) })).toBeNull();
    expect(await authorizeCredentials({ email: { $ne: "" }, password: "x" })).toBeNull();
  });

  it(`sperrt nach ${LOGIN_MAX_FAILURES} Fehlversuchen, auch bei richtigem Passwort`, async () => {
    for (let i = 0; i < LOGIN_MAX_FAILURES; i++) {
      expect(await authorizeCredentials({ email: EMAIL, password: "falsch" })).toBeNull();
    }
    await expect(authorizeCredentials({ email: EMAIL, password: PASSWORD })).rejects.toThrow("TooManyAttempts");
  });

  it("sperrt ohne vertrauenswürdige IP nicht alle Besucher gemeinsam (kein globaler Zähler)", async () => {
    for (let i = 0; i < LOGIN_MAX_FAILURES * 3; i++) {
      await authorizeCredentials({ email: `fremd${i}@example.test`, password: "x" });
    }
    expect(await authorizeCredentials({ email: EMAIL, password: PASSWORD })).not.toBeNull();
  });

  it("sperrt mit IP eine Adresse, die viele verschiedene Konten durchprobiert", async () => {
    for (let i = 0; i < LOGIN_MAX_FAILURES_PER_IP; i++) {
      await authorizeCredentials({ email: `opfer${i}@example.test`, password: "x" }, "1.2.3.4");
    }
    await expect(authorizeCredentials({ email: EMAIL, password: PASSWORD }, "1.2.3.4")).rejects.toThrow("TooManyAttempts");
    for (let i = 0; i < LOGIN_MAX_FAILURES_PER_IP; i++) resetFailures(`login:email:opfer${i}@example.test`);
  });

  it("protokolliert Anmeldung, Fehlversuch und Sperre, aber nie eingegebene Werte", async () => {
    const user = await prisma.user.findUniqueOrThrow({ where: { email: EMAIL } });
    const count = (action: string) => prisma.auditLog.count({ where: { action, actorId: user.id } });
    const before = { ok: await count("auth.login_success"), failed: await count("auth.login_failed"), locked: await count("auth.locked") };
    await authorizeCredentials({ email: EMAIL, password: PASSWORD });
    for (let i = 0; i < LOGIN_MAX_FAILURES; i++) await authorizeCredentials({ email: EMAIL, password: WRONG });
    expect(await count("auth.login_success")).toBe(before.ok + 1);
    expect(await count("auth.login_failed")).toBe(before.failed + LOGIN_MAX_FAILURES);
    expect(await count("auth.locked")).toBe(before.locked + 1);
    // Unbekannte Konten und eingegebene Werte erscheinen nirgends im Protokoll.
    await authorizeCredentials({ email: "versehentlich-passwort@example.test", password: WRONG });
    const all = JSON.stringify(await prisma.auditLog.findMany({ where: { action: { startsWith: "auth." } } }));
    expect(all).not.toContain(WRONG);
    expect(all).not.toContain("versehentlich-passwort");
    expect(all).not.toContain(PASSWORD);
  });

  it("hebt die Sperre nach Ablauf des Zeitfensters auf", () => {
    const now = Date.now();
    for (let i = 0; i < LOGIN_MAX_FAILURES; i++) recordFailure("login:email:zeit", now);
    expect(isBlocked("login:email:zeit", now + 1000)).toBe(true);
    expect(isBlocked("login:email:zeit", now + 16 * 60 * 1000)).toBe(false);
  });
});
