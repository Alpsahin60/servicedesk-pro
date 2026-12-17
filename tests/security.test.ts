import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { NextRequest } from "next/server";
import { encode } from "next-auth/jwt";
import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { csvCell, toCsv } from "@/lib/csv";
import { proxy } from "@/proxy";
import { GET as exportCsv } from "@/app/api/tickets/export/route";
import { createUser, loginAs, logout } from "./helpers";

describe("csvCell", () => {
  it("maskiert Kommas, Anführungszeichen und Zeilenumbrüche", () => {
    expect(csvCell('a,"b"\nc')).toBe('"a,""b""\nc"');
    expect(csvCell(null)).toBe("");
    expect(csvCell(new Date("2026-12-17T10:00:00Z"))).toBe("2026-12-17T10:00:00.000Z");
  });
  it("entschärft Formeln (CSV-Injektion)", () => {
    for (const evil of ["=HYPERLINK(\"http://evil\")", "+1+1", "-2+3", "@SUM(A1)", "\tcmd", "\rcmd"]) {
      expect(csvCell(evil).replace(/^"/, "")).toMatch(/^'/);
    }
    expect(csvCell("normaler Text")).toBe("normaler Text");
  });
  it("baut Kopfzeile und Zeilen", () => {
    expect(toCsv([{ a: 1, b: "x" }], [{ header: "A", value: (r) => r.a }, { header: "B", value: (r) => r.b }])).toBe("A,B\r\n1,x\r\n");
  });
});

describe("CSV-Export", () => {
  let aliceId: string, bobId: string, agentId: string;
  beforeAll(async () => {
    aliceId = (await createUser("e-alice@example.test", "USER")).id;
    bobId = (await createUser("e-bob@example.test", "USER")).id;
    agentId = (await createUser("e-agent@example.test", "AGENT")).id;
    await prisma.ticket.createMany({
      data: [
        { title: "=cmd|' /C calc'!A0", description: "d", creatorId: aliceId },
        { title: "Bobs geheimes Ticket", description: "d", creatorId: bobId },
      ],
    });
  });
  afterAll(() => prisma.$disconnect());

  const call = (qs = "") => exportCsv(new NextRequest(`http://localhost/api/tickets/export${qs}`));

  it("verlangt eine Anmeldung", async () => {
    logout();
    expect((await call()).status).toBe(401);
  });

  it("liefert einem USER nur eigene Tickets und entschärft Formeln", async () => {
    loginAs(aliceId, "USER");
    const res = await call();
    const text = await res.text();
    expect(res.headers.get("content-type")).toContain("text/csv");
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(text).not.toContain("Bobs geheimes Ticket");
    expect(text).toContain("'=cmd");
    expect(await prisma.auditLog.count({ where: { action: "tickets.exported", actorId: aliceId } })).toBe(1);
  });

  it("liefert Mitarbeitern alle Tickets und beachtet Filter", async () => {
    loginAs(agentId, "AGENT");
    const all = await (await call()).text();
    expect(all).toContain("Bobs geheimes Ticket");
    const filtered = await (await call("?q=geheimes")).text();
    expect(filtered).toContain("Bobs geheimes Ticket");
    expect(filtered).not.toContain("=cmd");
  });
});

describe("proxy (CSP und Zugriffsgate)", () => {
  afterEach(() => vi.unstubAllEnvs());
  const req = (path: string, cookie?: string) =>
    new NextRequest(`http://localhost${path}`, { headers: cookie ? { cookie } : {} });

  it("setzt eine strikte CSP mit frischem Nonce pro Anfrage, ohne unsafe-inline/eval", async () => {
    const a = (await proxy(req("/login"))).headers.get("content-security-policy")!;
    const b = (await proxy(req("/login"))).headers.get("content-security-policy")!;
    expect(a).toContain("script-src 'self' 'nonce-");
    expect(a).toContain("'strict-dynamic'");
    expect(a).toContain("frame-ancestors 'none'");
    expect(a).toContain("object-src 'none'");
    expect(a).not.toContain("unsafe-inline");
    expect(a).not.toContain("unsafe-eval");
    expect(a).not.toBe(b);
  });

  it("leitet mit gesetztem Secret nicht angemeldete Besucher zum Login um", async () => {
    vi.stubEnv("NEXTAUTH_SECRET", `s-${randomUUID()}`);
    const res = await proxy(req("/tickets"));
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe("http://localhost/login");
    expect((await proxy(req("/login"))).status).toBe(200);
  });

  it("lässt Besucher mit gültigem Token durch und weist manipulierte Token ab", async () => {
    const secret = `s-${randomUUID()}`;
    vi.stubEnv("NEXTAUTH_SECRET", secret);
    const good = await encode({ token: { sub: "u1", role: "USER" }, secret });
    expect((await proxy(req("/tickets", `next-auth.session-token=${good}`))).status).toBe(200);
    const forged = await encode({ token: { sub: "u1" }, secret: `other-${randomUUID()}` });
    expect((await proxy(req("/tickets", `next-auth.session-token=${forged}`))).status).toBe(307);
    expect((await proxy(req("/tickets", "next-auth.session-token=müll"))).status).toBe(307);
  });
});
