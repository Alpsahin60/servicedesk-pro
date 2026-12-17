import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import bcrypt from "bcryptjs";
import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { authorizeCredentials } from "@/lib/auth";
import { LOGIN_MAX_FAILURES, isBlocked, recordFailure, resetFailures } from "@/lib/rate-limit";

const EMAIL = "login-test@example.test";
// Testpasswort pro Lauf erzeugen, nichts Festes im Code.
const PASSWORD = `pw-${randomUUID()}`;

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
  for (const key of [`login:email:${EMAIL}`, "login:ip:1.2.3.4", "login:ip:unknown", "login:email:nobody@example.test"]) {
    resetFailures(key);
  }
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
      expect(await authorizeCredentials({ email: EMAIL, password: "falsch" }, "1.2.3.4")).toBeNull();
    }
    await expect(authorizeCredentials({ email: EMAIL, password: PASSWORD }, "1.2.3.4")).rejects.toThrow("TooManyAttempts");
  });

  it("sperrt eine IP, die viele verschiedene Konten durchprobiert", async () => {
    for (let i = 0; i < LOGIN_MAX_FAILURES; i++) {
      await authorizeCredentials({ email: `opfer${i}@example.test`, password: "x" }, "1.2.3.4");
    }
    await expect(authorizeCredentials({ email: EMAIL, password: PASSWORD }, "1.2.3.4")).rejects.toThrow("TooManyAttempts");
    for (let i = 0; i < LOGIN_MAX_FAILURES; i++) resetFailures(`login:email:opfer${i}@example.test`);
  });

  it("hebt die Sperre nach Ablauf des Zeitfensters auf", () => {
    const now = Date.now();
    for (let i = 0; i < LOGIN_MAX_FAILURES; i++) recordFailure("login:email:zeit", now);
    expect(isBlocked("login:email:zeit", now + 1000)).toBe(true);
    expect(isBlocked("login:email:zeit", now + 16 * 60 * 1000)).toBe(false);
  });
});
