import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { execSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";
import { encode } from "next-auth/jwt";
import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import { prisma } from "@/lib/prisma";
import { ticketScope, parseId, isFormData } from "@/lib/tickets";
import { isStaff } from "@/lib/session";
import { addComment, updateTicket } from "@/app/(app)/tickets/[id]/actions";
import { updateUser, createUser as adminCreateUser } from "@/app/(app)/admin/actions";
import { createTicket } from "@/app/(app)/tickets/new/actions";
import { GET as exportCsv } from "@/app/api/tickets/export/route";
import { proxy } from "@/proxy";
import { authOptions } from "@/lib/auth";
import { createUser, form, loginAs } from "./helpers";

vi.setConfig({ testTimeout: 120_000 });

let aliceId: string, agentId: string, adminId: string, ticketId: string;
beforeAll(async () => {
  aliceId = (await createUser("hd-alice@example.test", "USER")).id;
  agentId = (await createUser("hd-agent@example.test", "AGENT")).id;
  adminId = (await createUser("hd-admin@example.test", "ADMIN")).id;
  ticketId = (await prisma.ticket.create({ data: { title: "Hardening", description: "x", creatorId: aliceId } })).id;
});
afterAll(() => prisma.$disconnect());

describe("Rechte: Positivliste", () => {
  it("unbekannte Rollen sehen nichts und gelten nicht als Mitarbeiter", async () => {
    const odd = { id: "x", role: "ROOT" as never };
    expect(isStaff(odd)).toBe(false);
    expect(await prisma.ticket.count({ where: ticketScope(odd) })).toBe(0);
    expect(await prisma.ticket.count({ where: ticketScope({ id: "x", role: "AGENT" }) })).toBeGreaterThan(0);
  });
});

describe("Argumente der Server Actions kommen vom Client", () => {
  const evil: unknown[] = [42, { not: "x" }, { in: ["a", "b"] }, ["a"], null, undefined, "", "a".repeat(200), "x' OR '1'='1"];

  it("parseId lässt nur einfache Kennungen durch", () => {
    expect(parseId("cmxs4gfzs0001u3fsi0kc3iit")).toBe("cmxs4gfzs0001u3fsi0kc3iit");
    for (const bad of evil) expect(parseId(bad)).toBeNull();
    expect(isFormData(new FormData())).toBe(true);
    expect(isFormData({ get: () => "x" })).toBe(false);
  });

  it("addComment und updateTicket verarbeiten keine Objekte oder Zahlen als Ticket-ID", async () => {
    loginAs(aliceId, "USER");
    const before = await prisma.comment.count();
    for (const bad of evil) expect(await addComment(bad, {}, form({ content: "Hallo" }))).toMatchObject({ code: "not_found" });
    expect(await prisma.comment.count()).toBe(before); // nichts wurde geschrieben, auch nicht auf "das erste eigene Ticket"
    loginAs(agentId, "AGENT");
    for (const bad of evil) expect(await updateTicket(bad, {}, form({}))).toMatchObject({ code: "not_found" });
  });

  it("alle Aktionen weisen Aufrufe ohne FormData ab, statt mit HTTP 500 zu enden", async () => {
    loginAs(adminId, "ADMIN");
    const nothing = undefined as unknown as FormData;
    expect(await addComment(ticketId, {}, nothing)).toMatchObject({ code: "invalid" });
    expect(await createTicket({}, nothing)).toMatchObject({ code: "invalid" });
    expect(await adminCreateUser({}, nothing)).toMatchObject({ code: "invalid" });
    expect(await updateUser(adminId, {}, { get: () => "x" } as unknown as FormData)).toMatchObject({ code: "invalid" });
    expect(await updateUser({ not: "x" }, {}, form({ role: "USER", teamId: "" }))).toMatchObject({ code: "not_found" });
  });

  it("ein gelöschtes Konto bekommt eine Meldung statt eines Datenbankfehlers", async () => {
    const gone = await createUser("hd-gone@example.test", "USER");
    loginAs(gone.id, "USER");
    await prisma.user.delete({ where: { id: gone.id } });
    expect(await createTicket({}, form({ title: "Hallo", description: "Beschreibung", categoryId: "x", impact: "LOW", urgency: "LOW" }))).toMatchObject({ code: "unauthorized" });
  });
});

describe("Audit: Änderungen ohne Prioritätswechsel", () => {
  it("protokolliert Auswirkung/Dringlichkeit und den Grund auch ohne neue Zuweisung", async () => {
    const t = await prisma.ticket.create({ data: { title: "Triage", description: "x", creatorId: aliceId, impact: "LOW", urgency: "LOW", priority: "LOW" } });
    loginAs(agentId, "AGENT");
    const version = t.updatedAt.toISOString();
    // LOW/MEDIUM ergibt weiterhin LOW: die Priorität bleibt, Auswirkung/Dringlichkeit ändern sich trotzdem.
    const r = await updateTicket(t.id, {}, form({ status: "OPEN", impact: "LOW", urgency: "MEDIUM", assigneeId: "", reason: "Nutzer hat mehr Details genannt", reasonCode: "OTHER", version }));
    expect(r.ok).toBe(true);
    const entry = await prisma.auditLog.findFirstOrThrow({ where: { entityId: t.id, action: "ticket.triage_changed" } });
    expect(JSON.parse(entry.details)).toMatchObject({ impact: "LOW", urgency: "MEDIUM", reason: "Nutzer hat mehr Details genannt" });
  });
});

describe("Export und Proxy", () => {
  it("weist Anfragen von fremden Seiten (cross-site) ab", async () => {
    loginAs(agentId, "AGENT");
    const res = await exportCsv(new NextRequest("http://localhost/api/tickets/export", { headers: { "sec-fetch-site": "cross-site" } }));
    expect(res.status).toBe(403);
    expect((await exportCsv(new NextRequest("http://localhost/api/tickets/export", { headers: { "sec-fetch-site": "same-origin" } }))).status).toBe(200);
  });

  it("schickt Nicht-Admins schon im Proxy weg, Admins nicht", async () => {
    const secret = `s-${randomUUID()}`;
    vi.stubEnv("NEXTAUTH_SECRET", secret);
    const cookie = async (role: string) => `next-auth.session-token=${await encode({ token: { sub: "u", role }, secret })}`;
    const call = async (path: string, role: string) => proxy(new NextRequest(`http://localhost${path}`, { headers: { cookie: await cookie(role) } }));
    const user = await call("/admin", "USER");
    expect(user.status).toBe(307);
    expect(user.headers.get("location")).toBe("http://localhost/");
    expect((await call("/admin/irgendwas", "AGENT")).status).toBe(307);
    expect((await call("/admin", "ADMIN")).status).toBe(200);
    expect((await call("/administrator-fan-seite", "USER")).status).toBe(200); // Präfix nur mit Schrägstrich
    vi.unstubAllEnvs();
  });
});

describe("IP-Sperre und X-Forwarded-For", () => {
  const authorize = (authOptions.providers[0] as unknown as { options: { authorize: (c: unknown, r: unknown) => Promise<unknown> } }).options.authorize;
  const pw = `pw-${randomUUID()}`;

  it("benutzt den Header ohne eingestellten Proxy nie: gefälschte Werte erzeugen keine fremde Sperre", async () => {
    vi.stubEnv("TRUST_PROXY", "");
    const target = "6.6.6.6"; // vom Angreifer behauptet, gehört dem Opfer
    for (let i = 0; i < 25; i++) {
      await authorize({ email: `nobody${i}@example.test`, password: "x" }, { headers: { "x-forwarded-for": target } });
    }
    const user = await createUser("hd-ip@example.test", "USER");
    await prisma.user.update({ where: { id: user.id }, data: { password: bcrypt.hashSync(pw, 4) } });
    // Das Opfer von 6.6.6.6 kann sich trotzdem anmelden.
    expect(await authorize({ email: "hd-ip@example.test", password: pw }, { headers: { "x-forwarded-for": target } })).toMatchObject({ email: "hd-ip@example.test" });
    vi.unstubAllEnvs();
  });

  it("liest mit eingestelltem Proxy von rechts: der vorne eingefügte Wert zählt nicht", async () => {
    vi.stubEnv("TRUST_PROXY", "1");
    const victimIp = "203.0.113.50";
    // Angreifer schickt vorne eine erfundene Adresse, der Proxy hängt hinten die echte (die des Angreifers) an.
    for (let i = 0; i < 25; i++) {
      // Ab dem 21. Versuch ist die Adresse des Angreifers gesperrt (TooManyAttempts), das ist gewollt.
      await authorize({ email: `nobody-b${i}@example.test`, password: "x" }, { headers: { "x-forwarded-for": `${victimIp}, 198.51.100.7` } }).catch(() => null);
    }
    // Die Adresse des Opfers (vorne eingetragen) wurde nicht gesperrt.
    expect(await authorize({ email: "hd-ip@example.test", password: pw }, { headers: { "x-forwarded-for": `${victimIp}` } })).not.toBeNull();
    // Die echte Adresse des Angreifers (rechts) ist gesperrt.
    await expect(authorize({ email: "hd-ip@example.test", password: pw }, { headers: { "x-forwarded-for": "1.1.1.1, 198.51.100.7" } })).rejects.toThrow("TooManyAttempts");
    vi.unstubAllEnvs();
  });
});

describe("Seed-Skript", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sdp-seed-"));
  const url = `file:${path.join(dir, "seed.db").replace(/\\/g, "/")}`;
  const run = (env: Record<string, string> = {}) =>
    execSync("npx tsx prisma/seed.ts", { env: { ...process.env, DATABASE_URL: url, ...env }, stdio: "pipe" }).toString();
  afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

  it("ist wiederholbar, legt Tickets nur einmal an und das ausgegebene Passwort gilt", async () => {
    execSync("npx prisma migrate deploy", { env: { ...process.env, DATABASE_URL: url }, stdio: "pipe" });
    const first = run();
    const second = run();
    const password = /shown once\): (\S+)/.exec(second)?.[1];
    expect(password).toBeTruthy();
    const db = new PrismaClient({ datasourceUrl: url });
    try {
      expect(await db.ticket.count()).toBe(3); // nach zwei Läufen nicht 6
      const numbers = (await db.ticket.findMany({ select: { number: true, priority: true, impact: true, urgency: true, dueAt: true, teamId: true } }));
      expect(new Set(numbers.map((t) => t.number)).size).toBe(3);
      for (const t of numbers) expect(t.dueAt).not.toBeNull();
      expect(await db.assignmentLog.count()).toBeGreaterThan(0);
      const admin = await db.user.findUniqueOrThrow({ where: { email: "admin@example.com" } });
      expect(await bcrypt.compare(password!, admin.password!)).toBe(true); // das Passwort des zweiten Laufs gilt
      expect(first).not.toBe(second);
    } finally {
      await db.$disconnect();
    }
  });

  it("gibt ein selbst gewähltes Passwort nie aus", () => {
    const own = `own-${randomUUID()}`;
    const out = run({ SEED_PASSWORD: own });
    expect(out).not.toContain(own);
    expect(out).toContain("SEED_PASSWORD");
  });

  it("weigert sich in Produktion", () => {
    expect(() => run({ NODE_ENV: "production" })).toThrow();
  });
});

describe("Sitzungs-Callbacks von NextAuth", () => {
  const { jwt, session } = authOptions.callbacks!;

  it("jwt setzt Rolle und Anmeldezeitpunkt nur beim Anmelden und überschreibt ihn bei Erneuerungen nie", async () => {
    const first = await jwt!({ token: { sub: "u1" }, user: { id: "u1", role: "AGENT" } } as never);
    expect(first.role).toBe("AGENT");
    const loginAt = first.loginAt!;
    expect(Math.abs(Date.now() - loginAt)).toBeLessThan(5000);
    await new Promise((r) => setTimeout(r, 15));
    const refreshed = await jwt!({ token: first } as never); // spätere Session-Abfrage ohne user
    expect(refreshed.loginAt).toBe(loginAt);
  });

  it("session übernimmt Kennung, Rolle und Anmeldezeitpunkt, aber nie ein Passwort", async () => {
    const result = await session!({ session: { user: { name: "A" } }, token: { sub: "u1", role: "USER", loginAt: 123, password: "x" } } as never);
    expect(result).toMatchObject({ loginAt: 123, user: { id: "u1", role: "USER" } });
    expect(JSON.stringify(result)).not.toContain("password");
  });
});

describe("Seiten ohne Passwort-Hash", () => {
  it("die Admin-Seite gibt keinen Hash aus, auch wenn Benutzer einen haben", async () => {
    const { renderToStaticMarkup } = await import("react-dom/server");
    const Admin = (await import("@/app/(app)/admin/page")).default;
    // Wert zur Laufzeit gebaut: sieht aus wie ein bcrypt-Hash, ist aber frei erfunden.
    const fakeHash = ["", "2b", "12", randomUUID().replace(/-/g, "") + randomUUID().replace(/-/g, "").slice(0, 21)].join("$");
    await prisma.user.update({ where: { id: aliceId }, data: { password: fakeHash } });
    loginAs(adminId, "ADMIN");
    const html = renderToStaticMarkup(await Admin());
    expect(html).toContain("hd-alice@example.test");
    expect(html).not.toContain("$2b$");
    expect(html).not.toContain(fakeHash.slice(-30));
  });
});

describe("Sicherheits-Header", () => {
  it("next.config setzt alle Header und verrät kein X-Powered-By", async () => {
    const config = (await import("../next.config")).default;
    const rules = await config.headers!();
    const keys = rules[0].headers.map((h) => h.key);
    for (const k of ["X-Content-Type-Options", "X-Frame-Options", "Referrer-Policy", "Permissions-Policy", "Strict-Transport-Security", "Cross-Origin-Opener-Policy", "Cross-Origin-Resource-Policy"]) {
      expect(keys).toContain(k);
    }
    expect(rules[0].headers.find((h) => h.key === "X-Frame-Options")?.value).toBe("DENY");
    expect(config.poweredByHeader).toBe(false);
  });
});

describe("Mengenbegrenzung Kommentare", () => {
  it("weist den 61. Kommentar innerhalb einer Stunde ab", async () => {
    const spammer = await createUser("hd-comments@example.test", "USER");
    const t = await prisma.ticket.create({ data: { title: "Kommentar-Limit", description: "x", creatorId: spammer.id } });
    await prisma.comment.createMany({ data: Array.from({ length: 60 }, () => ({ content: "c", ticketId: t.id, authorId: spammer.id })) });
    loginAs(spammer.id, "USER");
    expect(await addComment(t.id, {}, form({ content: "Nummer 61" }))).toMatchObject({ code: "rate_limited" });
    expect(await prisma.comment.count({ where: { ticketId: t.id } })).toBe(60);
  });
});
