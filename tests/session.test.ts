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
    const offenders = files.filter((f) => /dangerouslySetInnerHTML|\$queryRaw|\$executeRaw/.test(readFileSync(f, "utf8")));
    expect(offenders).toEqual([]);
  });

  it("wirft in Server Actions keine Fehler mehr für erwartbare Zustände", () => {
    const actions = files.filter((f) => f.endsWith("actions.ts"));
    expect(actions.length).toBeGreaterThan(0);
    for (const f of actions) expect(readFileSync(f, "utf8")).not.toMatch(/throw new Error/);
  });
});
