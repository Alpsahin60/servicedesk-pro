import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { prisma } from "@/lib/prisma";
import { createTicket } from "@/app/(app)/tickets/new/actions";
import { addComment, updateTicket } from "@/app/(app)/tickets/[id]/actions";
import { createUser, form, loginAs, logout } from "./helpers";

let aliceId: string, bobId: string, agentId: string, adminId: string, ticketId: string, categoryId: string, noTeamCategoryId: string, teamId: string;

beforeAll(async () => {
  aliceId = (await createUser("a-alice@example.test", "USER")).id;
  bobId = (await createUser("a-bob@example.test", "USER")).id;
  agentId = (await createUser("a-agent@example.test", "AGENT")).id;
  adminId = (await createUser("a-admin@example.test", "ADMIN")).id;
  const team = await prisma.team.create({ data: { name: "Test-Team" } });
  teamId = team.id;
  await prisma.user.update({ where: { id: agentId }, data: { teamId } });
  categoryId = (await prisma.category.create({ data: { name: "Test-Kategorie", teamId } })).id;
  noTeamCategoryId = (await prisma.category.create({ data: { name: "Ohne Team" } })).id;
  validForm = { title: "Drucker kaputt", description: "Druckt nichts mehr", impact: "MEDIUM", urgency: "HIGH", categoryId };
  ticketId = (await prisma.ticket.create({ data: { title: "Alices Ticket", description: "x", creatorId: aliceId } })).id;
});

afterAll(async () => {
  await prisma.$disconnect();
});

let validForm: Record<string, string>;

describe("createTicket", () => {
  const f = (o: Record<string, string> = {}) => form({ ...validForm, ...o });

  it("lehnt Aufrufe ohne Session ab", async () => {
    logout();
    expect(await createTicket({}, f())).toMatchObject({ code: "unauthorized" });
  });

  it("setzt Ersteller aus der Session und berechnet Priorität, Frist, Team und Zuweisung", async () => {
    loginAs(bobId, "USER");
    await expect(createTicket({}, f({ title: "Von Bob", creatorId: aliceId }))).rejects.toThrow(/REDIRECT:\/tickets\//);
    const t = await prisma.ticket.findFirst({ where: { title: "Von Bob" }, include: { assignments: true } });
    expect(t).toMatchObject({ creatorId: bobId, status: "OPEN", priority: "HIGH", teamId, assigneeId: agentId });
    expect(t?.dueAt).toBeInstanceOf(Date);
    expect(t?.assignments).toHaveLength(1);
    expect(t?.assignments[0]).toMatchObject({ automatic: true, toId: agentId });
    const log = await prisma.auditLog.findFirst({ where: { entity: "ticket", entityId: t!.id, action: "ticket.created" } });
    expect(log?.actorId).toBe(bobId);
  });

  it("nimmt die Priorität nie aus dem Formular", async () => {
    loginAs(bobId, "USER");
    await expect(createTicket({}, f({ title: "Priorität-Manipulation", impact: "LOW", urgency: "LOW", priority: "URGENT" }))).rejects.toThrow(/REDIRECT/);
    expect((await prisma.ticket.findFirst({ where: { title: "Priorität-Manipulation" } }))?.priority).toBe("LOW");
  });

  it("lässt normale Benutzer die höchste Auswirkung nicht selbst setzen, Mitarbeiter schon", async () => {
    loginAs(bobId, "USER");
    expect((await createTicket({}, f({ impact: "HIGH" }))).fieldErrors?.impact).toBeDefined();
    loginAs(agentId, "AGENT");
    await expect(createTicket({}, f({ title: "Ausfall Firma", impact: "HIGH", urgency: "HIGH" }))).rejects.toThrow(/REDIRECT/);
    expect((await prisma.ticket.findFirst({ where: { title: "Ausfall Firma" } }))?.priority).toBe("URGENT");
  });

  it("verlangt eine Kategorie und validiert alle Felder serverseitig", async () => {
    loginAs(bobId, "USER");
    expect((await createTicket({}, f({ categoryId: "" }))).fieldErrors?.categoryId).toBeDefined();
    expect((await createTicket({}, f({ title: "ab" }))).fieldErrors?.title).toBeDefined();
    expect((await createTicket({}, f({ impact: "GOTT" }))).fieldErrors?.impact).toBeDefined();
    expect((await createTicket({}, f({ urgency: "" }))).fieldErrors?.urgency).toBeDefined();
    expect((await createTicket({}, f({ description: "x".repeat(5001) }))).fieldErrors?.description).toBeDefined();
    expect((await createTicket({}, f({ categoryId: "erfunden" }))).error).toBe("Unknown category.");
  });

  it("lässt Tickets ohne Team-Mitglieder unzugewiesen", async () => {
    loginAs(bobId, "USER");
    await expect(createTicket({}, f({ title: "Ohne Team", categoryId: noTeamCategoryId }))).rejects.toThrow(/REDIRECT/);
    const t = await prisma.ticket.findFirst({ where: { title: "Ohne Team" }, include: { assignments: true } });
    expect(t?.assigneeId).toBeNull();
    expect(t?.assignments).toHaveLength(0);
  });

  it("verteilt auf das Teammitglied mit den wenigsten aktiven Tickets", async () => {
    const second = await createUser("a-agent2@example.test", "AGENT");
    await prisma.user.update({ where: { id: second.id }, data: { teamId } });
    loginAs(bobId, "USER");
    await expect(createTicket({}, f({ title: "Lastverteilung" }))).rejects.toThrow(/REDIRECT/);
    expect((await prisma.ticket.findFirst({ where: { title: "Lastverteilung" } }))?.assigneeId).toBe(second.id);
  });

  it("begrenzt die Anzahl neuer Tickets pro Stunde", async () => {
    const spammer = await createUser("a-spam@example.test", "USER");
    await prisma.ticket.createMany({
      data: Array.from({ length: 20 }, (_, i) => ({ title: `Spam ${i}`, description: "x", creatorId: spammer.id })),
    });
    loginAs(spammer.id, "USER");
    expect(await createTicket({}, f())).toMatchObject({ code: "rate_limited" });
  });
});

describe("addComment", () => {
  it("erlaubt dem Ersteller zu kommentieren", async () => {
    loginAs(aliceId, "USER");
    expect(await addComment(ticketId, {}, form({ content: "  Danke!  " }))).toEqual({ ok: true });
    const c = await prisma.comment.findFirst({ where: { ticketId } });
    expect(c).toMatchObject({ content: "Danke!", authorId: aliceId });
  });

  it("verbietet einem fremden USER das Kommentieren (OWASP A01)", async () => {
    loginAs(bobId, "USER");
    const before = await prisma.comment.count({ where: { ticketId } });
    expect(await addComment(ticketId, {}, form({ content: "Ich mische mit" }))).toMatchObject({ code: "not_found" });
    expect(await prisma.comment.count({ where: { ticketId } })).toBe(before);
  });

  it("erlaubt AGENT das Kommentieren jedes Tickets", async () => {
    loginAs(agentId, "AGENT");
    expect((await addComment(ticketId, {}, form({ content: "Wir kümmern uns." }))).ok).toBe(true);
  });

  it("lehnt leere und überlange Kommentare ab", async () => {
    loginAs(aliceId, "USER");
    expect((await addComment(ticketId, {}, form({ content: "   " }))).fieldErrors?.content).toBeDefined();
    expect((await addComment(ticketId, {}, form({ content: "x".repeat(2001) }))).fieldErrors?.content).toBeDefined();
  });

  it("lehnt Aufrufe ohne Session ab", async () => {
    logout();
    expect(await addComment(ticketId, {}, form({ content: "hi" }))).toMatchObject({ code: "unauthorized" });
  });
});

describe("updateTicket", () => {
  const reload = () => prisma.ticket.findUniqueOrThrow({ where: { id: ticketId } });
  // Das Formular sendet immer die Version, die der Benutzer gesehen hat.
  const change = async (o: Record<string, string> = {}, id = ticketId) =>
    form({
      status: "IN_PROGRESS", impact: "MEDIUM", urgency: "MEDIUM", assigneeId: "", reason: "", reasonCode: "OTHER",
      version: (await prisma.ticket.findUniqueOrThrow({ where: { id } })).updatedAt.toISOString(), ...o,
    });

  it("verbietet USER jede Änderung, auch am eigenen Ticket", async () => {
    loginAs(aliceId, "USER");
    expect(await updateTicket(ticketId, {}, await change())).toMatchObject({ code: "forbidden" });
    expect((await reload()).status).toBe("OPEN");
  });

  it("verlangt einen Grund für eine neue Zuweisung und protokolliert sie mit Kategorie", async () => {
    loginAs(agentId, "AGENT");
    const noReason = await updateTicket(ticketId, {}, await change({ assigneeId: agentId }));
    expect(noReason.fieldErrors?.reason).toBeDefined();
    expect((await reload()).assigneeId).toBeNull();

    expect((await updateTicket(ticketId, {}, await change({ assigneeId: agentId, reason: "Kennt das System", reasonCode: "EXPERTISE" }))).ok).toBe(true);
    expect(await reload()).toMatchObject({ status: "IN_PROGRESS", assigneeId: agentId });
    const log = await prisma.assignmentLog.findFirst({ where: { ticketId } });
    expect(log).toMatchObject({ toId: agentId, fromId: null, reason: "Kennt das System", reasonCode: "EXPERTISE", actorId: agentId, automatic: false });
    expect(await prisma.auditLog.count({ where: { entityId: ticketId, action: "ticket.assigned" } })).toBe(1);
    expect(await prisma.auditLog.count({ where: { entityId: ticketId, action: "ticket.status_changed" } })).toBe(1);
  });

  it("berechnet Priorität neu und startet die Frist nur dann neu", async () => {
    loginAs(adminId, "ADMIN");
    const before = await reload();
    expect(before.dueAt).toBeNull();
    expect((await updateTicket(ticketId, {}, await change({ impact: "HIGH", urgency: "HIGH", assigneeId: agentId }))).ok).toBe(true);
    const after = await reload();
    expect(after.priority).toBe("URGENT");
    expect(after.dueAt!.getTime()).toBeGreaterThan(Date.now()); // Uhr startet jetzt: 4 Arbeitsstunden
    expect(after.dueAt!.getTime() - Date.now()).toBeLessThan(4 * 24 * 3600 * 1000);
    expect(await prisma.auditLog.count({ where: { entityId: ticketId, action: "ticket.priority_changed" } })).toBe(1);

    // Nur der Status ändert sich: die Frist bleibt unverändert.
    const due = after.dueAt!.getTime();
    expect((await updateTicket(ticketId, {}, await change({ impact: "HIGH", urgency: "HIGH", assigneeId: agentId, status: "OPEN" }))).ok).toBe(true);
    expect((await reload()).dueAt!.getTime()).toBe(due);
  });

  it("verlangt einen Grund beim Herabstufen der Priorität", async () => {
    loginAs(agentId, "AGENT");
    const r = await updateTicket(ticketId, {}, await change({ impact: "LOW", urgency: "LOW", assigneeId: agentId, status: "OPEN" }));
    expect(r.fieldErrors?.reason).toBeDefined();
    expect((await reload()).priority).toBe("URGENT");
    expect((await updateTicket(ticketId, {}, await change({ impact: "LOW", urgency: "LOW", assigneeId: agentId, status: "OPEN", reason: "Fehlalarm" }))).ok).toBe(true);
    expect((await reload()).priority).toBe("LOW");
  });

  it("hält eine Fristverletzung dauerhaft fest (breachedAt), auch wenn die Frist später verschoben wird", async () => {
    const overdue = await prisma.ticket.create({
      data: { title: "Überfällig", description: "x", creatorId: aliceId, assigneeId: agentId, dueAt: new Date(Date.now() - 3600_000) },
    });
    loginAs(agentId, "AGENT");
    expect((await updateTicket(overdue.id, {}, await change({ impact: "HIGH", urgency: "HIGH", assigneeId: agentId, status: "OPEN" }, overdue.id), )).ok).toBe(true);
    const t = await prisma.ticket.findUniqueOrThrow({ where: { id: overdue.id } });
    expect(t.breachedAt?.getTime()).toBe(overdue.dueAt!.getTime());
    expect(t.dueAt!.getTime()).toBeGreaterThan(Date.now());
  });

  it("setzt resolvedAt beim Lösen, behält es bei RESOLVED -> CLOSED und löscht es beim Wiedereröffnen", async () => {
    loginAs(agentId, "AGENT");
    const keep = { impact: "LOW", urgency: "LOW", assigneeId: agentId };
    expect((await updateTicket(ticketId, {}, await change({ ...keep, status: "RESOLVED" }))).ok).toBe(true);
    const resolvedAt = (await reload()).resolvedAt!;
    expect(resolvedAt).toBeInstanceOf(Date);
    expect((await updateTicket(ticketId, {}, await change({ ...keep, status: "OPEN" }))).fieldErrors?.status).toBeDefined();
    expect((await updateTicket(ticketId, {}, await change({ ...keep, status: "CLOSED" }))).ok).toBe(true);
    expect((await reload()).resolvedAt!.getTime()).toBe(resolvedAt.getTime());
    expect((await updateTicket(ticketId, {}, await change({ ...keep, status: "IN_PROGRESS" }))).error).toMatch(/cannot change/);
    // Wiedereröffnen: Uhr startet neu, das Ticket ist nicht sofort überfällig.
    expect((await updateTicket(ticketId, {}, await change({ ...keep, status: "OPEN" }))).ok).toBe(true);
    const reopened = await reload();
    expect(reopened.resolvedAt).toBeNull();
    expect(reopened.dueAt!.getTime()).toBeGreaterThan(Date.now());
  });

  it("erkennt gleichzeitige Änderungen und überschreibt nichts (optimistisches Sperren)", async () => {
    loginAs(agentId, "AGENT");
    const stale = await change({ status: "IN_PROGRESS", impact: "LOW", urgency: "LOW", assigneeId: agentId });
    expect((await updateTicket(ticketId, {}, await change({ status: "RESOLVED", impact: "LOW", urgency: "LOW", assigneeId: agentId }))).ok).toBe(true);
    // Zweiter Benutzer speichert mit der alten Version: abgelehnt, Status bleibt RESOLVED.
    expect(await updateTicket(ticketId, {}, stale)).toMatchObject({ code: "conflict" });
    expect((await reload()).status).toBe("RESOLVED");
  });

  it("blockiert unveränderte Speicherung nicht, wenn der bisherige Bearbeiter keine Mitarbeiterrolle mehr hat", async () => {
    const former = await createUser("a-former@example.test", "USER");
    const t = await prisma.ticket.create({ data: { title: "Altlast", description: "x", creatorId: aliceId, assigneeId: former.id } });
    loginAs(agentId, "AGENT");
    expect((await updateTicket(t.id, {}, await change({ status: "RESOLVED", assigneeId: former.id }, t.id))).ok).toBe(true);
    // Die Zuweisung selbst auf einen Nicht-Mitarbeiter zu ändern bleibt verboten.
    expect((await updateTicket(t.id, {}, await change({ status: "RESOLVED", assigneeId: bobId, reason: "Test" }, t.id))).error).toBe("Invalid assignee.");
  });

  it("lehnt ungültigen Status, unbekanntes Ticket und fehlende Version ab", async () => {
    loginAs(agentId, "AGENT");
    expect((await updateTicket(ticketId, {}, await change({ status: "HACKED" }))).fieldErrors?.status).toBeDefined();
    expect(await updateTicket("gibt-es-nicht", {}, await change())).toMatchObject({ code: "not_found" });
    expect(await updateTicket(ticketId, {}, await change({ version: "" }))).toMatchObject({ code: "conflict" });
  });

  it("benachrichtigt den neuen Bearbeiter, aber nicht den, der selbst zuweist", async () => {
    const other = await createUser("a-other-agent@example.test", "AGENT");
    const t = await prisma.ticket.create({ data: { title: "Zu verteilen", description: "x", creatorId: aliceId } });
    loginAs(agentId, "AGENT");
    expect((await updateTicket(t.id, {}, await change({ assigneeId: other.id, reason: "Gehört zu dir" }, t.id))).ok).toBe(true);
    expect(await prisma.notification.count({ where: { userId: other.id } })).toBe(1);
    expect(await prisma.notification.count({ where: { userId: agentId, message: { contains: "Zu verteilen" } } })).toBe(0);
  });
});
