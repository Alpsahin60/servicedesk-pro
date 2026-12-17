import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { NextRequest } from "next/server";
import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { audit, auditThrottled } from "@/lib/audit";
import { addComment } from "@/app/(app)/tickets/[id]/actions";
import { updateUser, createUser as adminCreateUser } from "@/app/(app)/admin/actions";
import { GET as exportCsv } from "@/app/api/tickets/export/route";
import { listTickets, parseTicketQuery } from "@/lib/ticket-query";
import { clientIpFromForwarded, isBlocked, recordFailure, LOGIN_MAX_FAILURES } from "@/lib/rate-limit";
import { newPasswordSchema } from "@/lib/password";
import { createUser, form, loginAs } from "./helpers";

vi.setConfig({ testTimeout: 60_000 });

let aliceId: string, agentId: string, adminId: string, teamId: string;
beforeAll(async () => {
  aliceId = (await createUser("rf-alice@example.test", "USER")).id;
  agentId = (await createUser("rf-agent@example.test", "AGENT")).id;
  adminId = (await createUser("rf-admin@example.test", "ADMIN")).id;
  teamId = (await prisma.team.create({ data: { name: "RF-Team" } })).id;
  await prisma.user.update({ where: { id: agentId }, data: { teamId } });
});
afterAll(() => prisma.$disconnect());

describe("Kommentare und Status", () => {
  it("setzt ein gelöstes Ticket zurück, wenn der Ersteller antwortet, und benachrichtigt den Bearbeiter", async () => {
    const t = await prisma.ticket.create({
      data: { title: "Gelöst?", description: "x", creatorId: aliceId, assigneeId: agentId, status: "RESOLVED", resolvedAt: new Date(), priority: "MEDIUM" },
    });
    loginAs(aliceId, "USER");
    expect((await addComment(t.id, {}, form({ content: "Geht immer noch nicht" }))).ok).toBe(true);
    const after = await prisma.ticket.findUniqueOrThrow({ where: { id: t.id } });
    expect(after).toMatchObject({ status: "IN_PROGRESS", resolvedAt: null });
    expect(after.dueAt!.getTime()).toBeGreaterThan(Date.now());
    expect(await prisma.auditLog.count({ where: { entityId: t.id, action: "ticket.reopened_by_comment" } })).toBe(1);
    expect(await prisma.notification.count({ where: { userId: agentId, message: { contains: "reopened" } } })).toBe(1);
  });

  it("weist Kommentare normaler Benutzer auf geschlossenen Tickets ab, Mitarbeiter dürfen", async () => {
    const t = await prisma.ticket.create({ data: { title: "Zu", description: "x", creatorId: aliceId, status: "CLOSED" } });
    loginAs(aliceId, "USER");
    expect(await addComment(t.id, {}, form({ content: "Hallo?" }))).toMatchObject({ code: "invalid" });
    loginAs(agentId, "AGENT");
    expect((await addComment(t.id, {}, form({ content: "Abschlussnotiz" }))).ok).toBe(true);
  });

  it("erfasst die erste Reaktion eines Mitarbeiters nur einmal", async () => {
    const t = await prisma.ticket.create({ data: { title: "Reaktion", description: "x", creatorId: aliceId } });
    loginAs(aliceId, "USER");
    await addComment(t.id, {}, form({ content: "Noch da?" }));
    expect((await prisma.ticket.findUniqueOrThrow({ where: { id: t.id } })).firstResponseAt).toBeNull();
    loginAs(agentId, "AGENT");
    await addComment(t.id, {}, form({ content: "Ja" }));
    const first = (await prisma.ticket.findUniqueOrThrow({ where: { id: t.id } })).firstResponseAt!;
    await addComment(t.id, {}, form({ content: "Zweite Antwort" }));
    expect((await prisma.ticket.findUniqueOrThrow({ where: { id: t.id } })).firstResponseAt!.getTime()).toBe(first.getTime());
  });
});

describe("Admin: Herabstufung und letzter Administrator", () => {
  it("verteilt die aktiven Tickets eines herabgestuften Mitarbeiters neu und protokolliert es", async () => {
    const leaving = await createUser("rf-leaving@example.test", "AGENT");
    await prisma.user.update({ where: { id: leaving.id }, data: { teamId } });
    const t = await prisma.ticket.create({ data: { title: "Verwaist?", description: "x", creatorId: aliceId, assigneeId: leaving.id, teamId } });
    const done = await prisma.ticket.create({ data: { title: "Fertig", description: "x", creatorId: aliceId, assigneeId: leaving.id, status: "CLOSED" } });
    loginAs(adminId, "ADMIN");
    expect((await updateUser(leaving.id, {}, form({ role: "USER", teamId: "" }))).ok).toBe(true);
    // Neu verteilt an das einzige andere Teammitglied (agentId), geschlossene Tickets bleiben unberührt.
    expect((await prisma.ticket.findUniqueOrThrow({ where: { id: t.id } })).assigneeId).toBe(agentId);
    expect((await prisma.ticket.findUniqueOrThrow({ where: { id: done.id } })).assigneeId).toBe(leaving.id);
    expect(await prisma.assignmentLog.count({ where: { ticketId: t.id, fromId: leaving.id, toId: agentId } })).toBe(1);
  });

  it("lässt einen Admin einen anderen Admin herabstufen, solange mindestens ein Admin bleibt", async () => {
    const second = await createUser("rf-admin2@example.test", "ADMIN");
    loginAs(adminId, "ADMIN");
    expect((await updateUser(second.id, {}, form({ role: "AGENT", teamId: "" }))).ok).toBe(true);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: second.id } })).role).toBe("AGENT");
    expect((await updateUser(adminId, {}, form({ role: "AGENT", teamId: "" }))).error).toMatch(/own administrator role/);
  });

  it("meldet doppelte E-Mail-Adressen verständlich", async () => {
    loginAs(adminId, "ADMIN");
    const pw = `pw-${randomUUID()}`;
    const make = () => adminCreateUser({}, form({ name: "Dup", email: "rf-dup@example.test", role: "USER", teamId: "", password: pw }));
    expect((await make()).ok).toBe(true);
    expect((await make()).fieldErrors?.email).toBeDefined();
  });
});

describe("Liste: Umlaute, nicht zugewiesen, Fristen", () => {
  it("findet Umlaute unabhängig von der Schreibweise", async () => {
    await prisma.ticket.create({
      data: { title: "Über den Wolken", description: "Drucker", creatorId: aliceId, searchText: "über den wolken drucker" },
    });
    const staff = { id: agentId, role: "AGENT" as const };
    for (const q of ["über", "ÜBER", "Über", "wolken"]) {
      expect((await listTickets(staff, parseTicketQuery({ q }))).tickets.map((t) => t.title)).toContain("Über den Wolken");
    }
  });

  it("filtert nicht zugewiesene und überfällige Tickets, aber nur Mitarbeiter sehen 'unassigned'", async () => {
    const owner = await createUser("rf-owner@example.test", "USER");
    await prisma.ticket.createMany({
      data: [
        { title: "RF unassigned", description: "x", creatorId: owner.id },
        { title: "RF assigned", description: "x", creatorId: owner.id, assigneeId: agentId },
        { title: "RF overdue", description: "x", creatorId: owner.id, dueAt: new Date(Date.now() - 1000) },
        { title: "RF soon", description: "x", creatorId: owner.id, dueAt: new Date(Date.now() + 3600_000), assigneeId: agentId },
      ],
    });
    const titles = async (user: { id: string; role: "USER" | "AGENT" }, q: Record<string, string>) =>
      (await listTickets(user, parseTicketQuery({ q: "RF ", ...q }))).tickets.map((t) => t.title).sort();
    expect(await titles({ id: agentId, role: "AGENT" }, { unassigned: "1" })).toEqual(["RF overdue", "RF unassigned"]);
    expect(await titles({ id: agentId, role: "AGENT" }, { due: "overdue" })).toEqual(["RF overdue"]);
    expect(await titles({ id: agentId, role: "AGENT" }, { due: "soon" })).toEqual(["RF soon"]);
    // Für einen USER wirkt der Filter nicht (er sieht ohnehin nur eigene Tickets).
    expect((await titles({ id: owner.id, role: "USER" }, { unassigned: "1" })).length).toBe(4);
  });
});

describe("Export", () => {
  it("begrenzt Exporte pro Stunde und zeigt normalen Benutzern keine Mitarbeiter-E-Mails", async () => {
    const owner = await createUser("rf-exp@example.test", "USER");
    await prisma.ticket.create({ data: { title: "Mit Bearbeiter", description: "x", creatorId: owner.id, assigneeId: agentId } });
    await prisma.user.update({ where: { id: agentId }, data: { name: "Anna Agent" } });
    loginAs(owner.id, "USER");
    const call = () => exportCsv(new NextRequest("http://localhost/api/tickets/export"));
    const text = await (await call()).text();
    expect(text).toContain("Anna Agent");
    expect(text).not.toContain("rf-agent@example.test");
    for (let i = 1; i < 10; i++) expect((await call()).status).toBe(200);
    expect((await call()).status).toBe(429);
  });
});

describe("Protokoll und Rate-Limit", () => {
  it("auditThrottled schreibt höchstens einen gleichen Eintrag pro Minute", async () => {
    for (let i = 0; i < 5; i++) await auditThrottled(prisma, aliceId, "access.denied", "admin", "flood");
    expect(await prisma.auditLog.count({ where: { actorId: aliceId, entityId: "flood" } })).toBe(1);
  });

  it("kürzt lange Werte, ohne das JSON zu beschädigen", async () => {
    await audit(prisma, aliceId, "test.long", "ticket", "long", { reason: "x".repeat(5000), n: 1 });
    const row = await prisma.auditLog.findFirstOrThrow({ where: { entityId: "long" } });
    const parsed = JSON.parse(row.details);
    expect(parsed.reason).toHaveLength(200);
    expect(parsed.n).toBe(1);
  });

  it("liest die Client-IP von rechts: gefälschte Einträge vorne zählen nicht", () => {
    expect(clientIpFromForwarded("6.6.6.6, 203.0.113.9", 1)).toBe("203.0.113.9");
    expect(clientIpFromForwarded("6.6.6.6, 203.0.113.9, 10.0.0.1", 2)).toBe("203.0.113.9");
    expect(clientIpFromForwarded("1.2.3.4", 0)).toBeUndefined();
    expect(clientIpFromForwarded(undefined, 1)).toBeUndefined();
  });

  it("verliert bei einer Flut mit Fantasie-Schlüsseln die Sperre des Ziels nicht", () => {
    const target = `login:email:ziel-${randomUUID()}@example.test`;
    for (let i = 0; i < LOGIN_MAX_FAILURES - 1; i++) recordFailure(target);
    for (let i = 0; i < 12_000; i++) recordFailure(`login:email:flut-${i}@example.test`);
    recordFailure(target); // der fünfte Fehlversuch zählt weiter auf den alten vier
    expect(isBlocked(target)).toBe(true);
  });
});

describe("Passwortlänge in Bytes", () => {
  it("lehnt Passwörter über 72 Bytes ab, auch wenn sie weniger Zeichen haben", () => {
    expect(newPasswordSchema.safeParse("ä".repeat(40)).success).toBe(false); // 80 Bytes
    expect(newPasswordSchema.safeParse("a".repeat(72)).success).toBe(true);
    expect(newPasswordSchema.safeParse("a".repeat(73)).success).toBe(false);
    expect(newPasswordSchema.safeParse("kurz").success).toBe(false);
  });
});
