import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/session";
import { createUser, loginAs, logout } from "./helpers";

afterAll(() => prisma.$disconnect());

describe("getCurrentUser (synchron gegen die Datenbank)", () => {
  let adminId: string;
  beforeAll(async () => {
    adminId = (await createUser("sess-admin@example.test", "ADMIN")).id;
  });

  it("gibt null ohne Session zurück", async () => {
    logout();
    expect(await getCurrentUser()).toBeNull();
  });

  it("nimmt die Rolle aus der Datenbank, nicht aus der Session", async () => {
    loginAs(adminId, "ADMIN");
    expect((await getCurrentUser())?.role).toBe("ADMIN");
    await prisma.user.update({ where: { id: adminId }, data: { role: "USER" } });
    expect((await getCurrentUser())?.role).toBe("USER"); // Session behauptet weiter ADMIN
  });

  it("weist ein gelöschtes Konto sofort ab", async () => {
    const gone = await createUser("sess-gone@example.test", "AGENT");
    loginAs(gone.id, "AGENT");
    expect(await getCurrentUser()).not.toBeNull();
    await prisma.user.delete({ where: { id: gone.id } });
    expect(await getCurrentUser()).toBeNull();
  });

  it("weist unbekannte Rollen zurück", async () => {
    const odd = await createUser("sess-odd@example.test", "USER");
    await prisma.user.update({ where: { id: odd.id }, data: { role: "ROOT" } });
    loginAs(odd.id, "USER");
    expect(await getCurrentUser()).toBeNull();
  });
});

// Schutz vor Rückfällen: Benutzerzeilen nie komplett laden (enthielte den Passwort-Hash).
describe("Quellcode-Regeln", () => {
  const roots = ["app", "lib", "components"];
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const full = path.join(dir, name);
      if (statSync(full).isDirectory()) walk(full);
      else if (/\.(ts|tsx)$/.test(name)) files.push(full);
    }
  };
  roots.forEach((r) => walk(path.resolve(__dirname, "..", r)));

  it("lädt Benutzer-Relationen nie ohne select", () => {
    const offenders = files.filter((f) => /\b(creator|assignee|author|actor|user|team\.members)\s*:\s*true\b/.test(readFileSync(f, "utf8")));
    expect(offenders).toEqual([]);
  });

  it("hat weder dangerouslySetInnerHTML noch Raw-Queries", () => {
    // Einzige Ausnahme: die Sicherung braucht SQLite-eigene Befehle (VACUUM INTO, PRAGMA) mit festen Texten und
    // gebundenen Parametern, nie mit Benutzereingaben. Sie wird nur von Skripten benutzt, nicht von Seiten.
    const allowedRaw = path.join("lib", "backup.ts");
    const offenders = files.filter((f) => {
      const text = readFileSync(f, "utf8");
      if (/dangerouslySetInnerHTML/.test(text)) return true;
      return !f.endsWith(allowedRaw) && /\$queryRaw|\$executeRaw/.test(text);
    });
    expect(offenders).toEqual([]);
  });

  it("verwendet Raw-Queries nur in der Sicherung und die dort nicht mit Verkettung", () => {
    const text = readFileSync(path.resolve(__dirname, "..", "lib", "backup.ts"), "utf8");
    expect(text).not.toMatch(/\$(query|execute)RawUnsafe\(\s*[`"'][^`"']*\$\{/); // keine Einsetzung in Unsafe-Aufrufe
  });

  it("wirft in Server Actions keine Fehler mehr für erwartbare Zustände", () => {
    const actions = files.filter((f) => f.endsWith("actions.ts"));
    expect(actions.length).toBeGreaterThan(0);
    for (const f of actions) expect(readFileSync(f, "utf8")).not.toMatch(/throw new Error/);
  });
});

describe("Sitzungsdauer und Passwortwechsel", () => {
  it("lehnt Sitzungen ab, die älter als die absolute Höchstdauer sind", async () => {
    const u = await createUser("sess-old@example.test", "USER");
    loginAs(u.id, "USER", Date.now() - 9 * 3600 * 1000); // 9 Stunden alt, Limit 8 Stunden
    expect(await getCurrentUser()).toBeNull();
    loginAs(u.id, "USER", Date.now() - 3600 * 1000);
    expect(await getCurrentUser()).not.toBeNull();
  });

  it("lehnt Sitzungen ohne Anmeldezeitpunkt ab", async () => {
    const u = await createUser("sess-nologinat@example.test", "USER");
    (globalThis as { __testSession?: unknown }).__testSession = { user: { id: u.id, role: "USER" } };
    expect(await getCurrentUser()).toBeNull();
  });

  it("lehnt Sitzungen ab, die vor einem Passwortwechsel begonnen haben", async () => {
    const u = await createUser("sess-pw@example.test", "USER");
    const loginAt = Date.now() - 1000;
    loginAs(u.id, "USER", loginAt);
    expect(await getCurrentUser()).not.toBeNull();
    await prisma.user.update({ where: { id: u.id }, data: { passwordChangedAt: new Date() } });
    expect(await getCurrentUser()).toBeNull();
  });
});
