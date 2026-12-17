import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { addTimeEntry } from "@/app/(app)/tickets/[id]/time-actions";
import { GET as exportTime } from "@/app/api/time/export/route";
import { GET as exportTickets } from "@/app/api/tickets/export/route";
import { formatMinutes } from "@/lib/time-entries";
import { createUser, form, loginAs, logout } from "./helpers";

let aliceId: string, agentId: string, ticketId: string;
beforeAll(async () => {
  aliceId = (await createUser("te-alice@example.test", "USER")).id;
  agentId = (await createUser("te-agent@example.test", "AGENT")).id;
  ticketId = (await prisma.ticket.create({ data: { title: "Zeit", description: "x", creatorId: aliceId } })).id;
});
afterAll(() => prisma.$disconnect());

const entry = (o: Record<string, string> = {}) => form({ minutes: "30", note: "Treiber installiert", billable: "on", ...o });

describe("Zeiterfassung", () => {
  it("ist nur für angemeldete Mitarbeiter, nie für den Ersteller selbst", async () => {
    logout();
    expect(await addTimeEntry(ticketId, {}, entry())).toMatchObject({ code: "unauthorized" });
    loginAs(aliceId, "USER");
    expect(await addTimeEntry(ticketId, {}, entry())).toMatchObject({ code: "forbidden" });
    expect(await prisma.timeEntry.count({ where: { ticketId } })).toBe(0);
  });

  it("bucht Minuten mit Notiz und Kennzeichen verrechenbar und protokolliert es", async () => {
    loginAs(agentId, "AGENT");
    expect((await addTimeEntry(ticketId, {}, entry())).ok).toBe(true);
    expect((await addTimeEntry(ticketId, {}, form({ minutes: "15", note: "Rückfrage am Telefon" }))).ok).toBe(true); // Kontrollkästchen leer
    const rows = await prisma.timeEntry.findMany({ where: { ticketId }, orderBy: { createdAt: "asc" } });
    expect(rows.map((r) => [r.minutes, r.billable, r.userId])).toEqual([[30, true, agentId], [15, false, agentId]]);
    expect(await prisma.auditLog.count({ where: { action: "time.added", entityId: ticketId } })).toBe(2);
  });

  it("lehnt ungültige Eingaben ab: Null, negativ, Dezimal, zu gross, Text, leere Notiz", async () => {
    loginAs(agentId, "AGENT");
    for (const minutes of ["0", "-5", "1.5", "1441", "abc", ""]) {
      expect((await addTimeEntry(ticketId, {}, entry({ minutes }))).fieldErrors?.minutes, `minutes=${minutes}`).toBeDefined();
    }
    expect((await addTimeEntry(ticketId, {}, entry({ note: "  " }))).fieldErrors?.note).toBeDefined();
    expect((await addTimeEntry(ticketId, {}, entry({ note: "x".repeat(301) }))).fieldErrors?.note).toBeDefined();
    expect(await prisma.timeEntry.count({ where: { ticketId } })).toBe(2);
  });

  it("lehnt unbekannte Tickets und manipulierte IDs ab", async () => {
    loginAs(agentId, "AGENT");
    expect(await addTimeEntry("gibt-es-nicht", {}, entry())).toMatchObject({ code: "not_found" });
    expect(await addTimeEntry({ not: "x" }, {}, entry())).toMatchObject({ code: "not_found" });
  });

  it("formatiert Minuten lesbar", () => {
    expect([formatMinutes(5), formatMinutes(60), formatMinutes(95)]).toEqual(["5 min", "1 h", "1 h 35 min"]);
  });
});

describe("Export der Zeiten", () => {
  const call = (path: string) => exportTime(new NextRequest(`http://localhost/api/time/export${path}`));

  it("verlangt Anmeldung und Mitarbeiterrolle", async () => {
    logout();
    expect((await call("")).status).toBe(401);
    loginAs(aliceId, "USER");
    expect((await call("")).status).toBe(403);
  });

  it("liefert die Buchungen und entschärft Formeln in der Notiz", async () => {
    loginAs(agentId, "AGENT");
    await addTimeEntry(ticketId, {}, entry({ note: "=HYPERLINK(\"http://evil\")" }));
    const res = await call("");
    const bytes = new Uint8Array(await res.clone().arrayBuffer());
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]); // BOM, damit Excel Umlaute richtig liest
    const text = await res.text();
    expect(text).toContain("Treiber installiert");
    expect(text).toContain("'=HYPERLINK");
    expect(text).not.toMatch(/,=HYPERLINK/);
    expect(text.split("\r\n")[0]).toBe("date,ticket,ticket_title,organization,staff,minutes,billable,note");
  });

  it("filtert nach Monat und ignoriert ungültige Monatsangaben", async () => {
    loginAs(agentId, "AGENT");
    expect((await (await call("?month=1999-01")).text()).trim().split("\r\n")).toHaveLength(1); // nur Kopfzeile
    expect((await (await call("?month=kaputt' OR 1=1")).text()).split("\r\n").length).toBeGreaterThan(2);
  });

  it("weist Anfragen von fremden Seiten ab und begrenzt Exporte pro Stunde", async () => {
    loginAs(agentId, "AGENT");
    const cross = await exportTime(new NextRequest("http://localhost/api/time/export", { headers: { "sec-fetch-site": "cross-site" } }));
    expect(cross.status).toBe(403);
    const other = await createUser("te-limit@example.test", "AGENT");
    loginAs(other.id, "AGENT");
    for (let i = 0; i < 10; i++) expect((await call("")).status).toBe(200);
    expect((await call("")).status).toBe(429);
  });

  it("die Ticketliste zeigt Zeiten nur Mitarbeitern", async () => {
    loginAs(agentId, "AGENT");
    const staff = await (await exportTickets(new NextRequest("http://localhost/api/tickets/export?q=Zeit"))).text();
    expect(staff).toMatch(/minutes_total,minutes_billable/);
    expect(staff).toMatch(/,\d+,\d+\r\n/);
    loginAs(aliceId, "USER");
    const own = await (await exportTickets(new NextRequest("http://localhost/api/tickets/export?q=Zeit"))).text();
    expect(own).toContain("Zeit");
    expect(own).not.toMatch(/,\d+,\d+\r\n/); // Spalten sind leer
  });
});
