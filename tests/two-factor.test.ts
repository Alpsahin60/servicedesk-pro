import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import bcrypt from "bcryptjs";
import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { authorizeCredentials } from "@/lib/auth";
import { confirmSetup, startSetup, verifySecondFactor } from "@/lib/two-factor";
import { decryptSecret, hotp, stepOf } from "@/lib/totp";
import { startTwoFactor, confirmTwoFactor, disableTwoFactor } from "@/app/(app)/account/two-factor-actions";
import { LOGIN_MAX_FAILURES, resetFailures } from "@/lib/rate-limit";
import { form, loginAs, logout } from "./helpers";

vi.setConfig({ testTimeout: 60_000 });
vi.stubEnv("NEXTAUTH_SECRET", `test-${randomUUID()}-secret-material`);

const PASSWORD = `pw-${randomUUID()}`;
let userId: string;
const EMAIL = "tfa-user@example.test";

const codeAt = async (offset: number) => {
  const u = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
  return hotp(decryptSecret(u.totpSecret!), stepOf(Date.now()) + offset);
};
const currentCode = () => codeAt(0);

beforeAll(async () => {
  userId = (await prisma.user.create({ data: { email: EMAIL, role: "AGENT", password: bcrypt.hashSync(PASSWORD, 4) } })).id;
});
afterAll(() => prisma.$disconnect());

describe("Einrichtung", () => {
  it("verlangt Anmeldung und legt das Geheimnis nur verschlüsselt ab", async () => {
    logout();
    expect(await startTwoFactor()).toMatchObject({ code: "unauthorized" });
    loginAs(userId, "AGENT");
    const r = await startTwoFactor();
    expect(r.payload?.secret).toMatch(/^[A-Z2-7]{32}$/);
    expect(r.payload?.uri).toContain(r.payload!.secret!);
    const u = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
    expect(u.totpEnabled).toBe(false); // noch nicht aktiv
    expect(u.totpSecret).not.toContain(r.payload!.secret!);
  });

  it("aktiviert erst mit gültigem Code und zeigt Wiederherstellungscodes einmal, gespeichert nur als Hash", async () => {
    loginAs(userId, "AGENT");
    const bad = await confirmTwoFactor({}, form({ code: "000000" === (await currentCode()) ? "000001" : "000000" }));
    expect(bad.fieldErrors?.code).toBeDefined();
    expect((await prisma.user.findUniqueOrThrow({ where: { id: userId } })).totpEnabled).toBe(false);

    const ok = await confirmTwoFactor({}, form({ code: await currentCode() }));
    expect(ok.ok).toBe(true);
    const codes = ok.payload!.recoveryCodes!;
    expect(codes).toHaveLength(8);
    const stored = await prisma.recoveryCode.findMany({ where: { userId } });
    expect(stored).toHaveLength(8);
    expect(JSON.stringify(stored)).not.toContain(codes[0].replace("-", ""));
    expect((await prisma.user.findUniqueOrThrow({ where: { id: userId } })).totpEnabled).toBe(true);
    expect(await prisma.auditLog.count({ where: { action: "user.totp_enabled", actorId: userId } })).toBe(1);
    (globalThis as { __codes?: string[] }).__codes = codes;
  });

  it("ersetzt einen aktiven zweiten Faktor nicht stillschweigend", async () => {
    loginAs(userId, "AGENT");
    expect(await startTwoFactor()).toMatchObject({ code: "invalid" });
  });
});

describe("Anmeldung mit zweitem Faktor", () => {
  const reset = () => { resetFailures(`login:email:${EMAIL}`); };

  it("verlangt den Code erst nach richtigem Passwort (kein Hinweis für Fremde)", async () => {
    reset();
    expect(await authorizeCredentials({ email: EMAIL, password: `wrong-${randomUUID()}` })).toBeNull(); // gleiche Antwort wie ohne 2FA
    await expect(authorizeCredentials({ email: EMAIL, password: PASSWORD })).rejects.toThrow("TotpRequired");
  });

  it("lehnt falsche Codes ab, zählt sie als Fehlversuch und sperrt danach", async () => {
    reset();
    for (let i = 0; i < LOGIN_MAX_FAILURES; i++) {
      expect(await authorizeCredentials({ email: EMAIL, password: PASSWORD, code: "123456" === (await currentCode()) ? "654321" : "123456" })).toBeNull();
    }
    await expect(authorizeCredentials({ email: EMAIL, password: PASSWORD, code: await currentCode() })).rejects.toThrow("TooManyAttempts");
    expect(await prisma.auditLog.count({ where: { action: "auth.totp_failed", actorId: userId } })).toBe(LOGIN_MAX_FAILURES);
  });

  it("nimmt einen gültigen Code genau einmal an (Schutz vor Wiederverwendung)", async () => {
    reset();
    // Der Code der Einrichtung (aktueller Schritt) ist verbraucht; ein Code des nächsten Zeitschritts ist noch im Fenster gültig.
    const code = await codeAt(1);
    const first = await authorizeCredentials({ email: EMAIL, password: PASSWORD, code });
    expect(first).toMatchObject({ email: EMAIL });
    expect(first).not.toHaveProperty("totpSecret");
    expect(await authorizeCredentials({ email: EMAIL, password: PASSWORD, code })).toBeNull(); // derselbe Code ein zweites Mal
    expect(await authorizeCredentials({ email: EMAIL, password: PASSWORD, code: await currentCode() })).toBeNull(); // älterer Schritt
    reset();
  });

  it("nimmt Wiederherstellungscodes genau einmal an, unabhängig von der Schreibweise", async () => {
    reset();
    const [code] = (globalThis as { __codes?: string[] }).__codes!;
    expect(await authorizeCredentials({ email: EMAIL, password: PASSWORD, code: code.toLowerCase() })).not.toBeNull();
    reset();
    expect(await authorizeCredentials({ email: EMAIL, password: PASSWORD, code })).toBeNull();
    expect(await prisma.recoveryCode.count({ where: { userId, usedAt: { not: null } } })).toBe(1);
    reset();
  });

  it("gleichzeitig eingelöste Wiederherstellungscodes gelingen nur einmal", async () => {
    const [, code] = (globalThis as { __codes?: string[] }).__codes!;
    const u = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
    const results = await Promise.all([verifySecondFactor(u, code), verifySecondFactor(u, code), verifySecondFactor(u, code)]);
    expect(results.filter(Boolean)).toHaveLength(1);
  });
});

describe("Ausschalten", () => {
  it("verlangt das richtige Passwort und ist bei Pflicht für die Rolle gesperrt", async () => {
    loginAs(userId, "AGENT");
    expect((await disableTwoFactor({}, form({ password: "falsch" }))).fieldErrors?.password).toBeDefined();
    vi.stubEnv("REQUIRE_2FA_STAFF", "1");
    expect(await disableTwoFactor({}, form({ password: PASSWORD }))).toMatchObject({ code: "forbidden" });
    vi.stubEnv("REQUIRE_2FA_STAFF", "");
    expect((await disableTwoFactor({}, form({ password: PASSWORD }))).ok).toBe(true);
    const u = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
    expect(u).toMatchObject({ totpEnabled: false, totpSecret: null });
    expect(await prisma.recoveryCode.count({ where: { userId } })).toBe(0);
  });

  it("confirmSetup lehnt ab, wenn nichts eingerichtet wurde", async () => {
    expect(await confirmSetup(userId, "123456")).toBeNull();
    await startSetup(userId, EMAIL);
  });
});
