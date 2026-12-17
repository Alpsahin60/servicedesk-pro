import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { prisma } from "@/lib/prisma";
import { createTicket } from "@/app/tickets/new/actions";
import { addComment, updateTicket } from "@/app/tickets/[id]/actions";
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
  validForm = { title: "Drucker kaputt", description: "Druckt nichts mehr", impact: "HIGH", urgency: "HIGH", categoryId };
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
    expect(t).toMatchObject({ creatorId: bobId, status: "OPEN", priority: "URGENT", teamId, assigneeId: agentId });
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
  const change = (o: Record<string, string> = {}) =>
    form({ status: "IN_PROGRESS", impact: "MEDIUM", urgency: "MEDIUM", assigneeId: "", reason: "", ...o });
  const reload = () => prisma.ticket.findUnique({ where: { id: ticketId } });

  it("verbietet USER jede Änderung, auch am eigenen Ticket", async () => {
    loginAs(aliceId, "USER");
    expect(await updateTicket(ticketId, {}, change())).toMatchObject({ code: "forbidden" });
    expect((await reload())?.status).toBe("OPEN");
  });

  it("verlangt einen Grund für eine neue Zuweisung und protokolliert sie", async () => {
    loginAs(agentId, "AGENT");
    const noReason = await updateTicket(ticketId, {}, change({ assigneeId: agentId }));
    expect(noReason.fieldErrors?.reason).toBeDefined();
    expect((await reload())?.assigneeId).toBeNull();

    expect((await updateTicket(ticketId, {}, change({ assigneeId: agentId, reason: "Kennt das System" }))).ok).toBe(true);
    expect(await reload()).toMatchObject({ status: "IN_PROGRESS", assigneeId: agentId });
    const log = await prisma.assignmentLog.findFirst({ where: { ticketId } });
    expect(log).toMatchObject({ toId: agentId, fromId: null, reason: "Kennt das System", actorId: agentId, automatic: false });
    expect(await prisma.auditLog.count({ where: { entityId: ticketId, action: "ticket.assigned" } })).toBe(1);
    expect(await prisma.auditLog.count({ where: { entityId: ticketId, action: "ticket.status_changed" } })).toBe(1);
  });

  it("berechnet Priorität und Frist bei neuer Auswirkung/Dringlichkeit neu", async () => {
    loginAs(adminId, "ADMIN");
    const before = await reload();
    expect((await updateTicket(ticketId, {}, change({ impact: "HIGH", urgency: "HIGH", assigneeId: agentId }))).ok).toBe(true);
    const after = await reload();
    expect(after?.priority).toBe("URGENT");
    expect(after?.dueAt?.getTime()).toBeLessThan(before!.dueAt!.getTime());
    expect(await prisma.auditLog.count({ where: { entityId: ticketId, action: "ticket.priority_changed" } })).toBe(1);
  });

  it("setzt resolvedAt beim Lösen und löscht es beim Wiedereröffnen; sperrt unerlaubte Übergänge", async () => {
    loginAs(agentId, "AGENT");
    expect((await updateTicket(ticketId, {}, change({ status: "RESOLVED", assigneeId: agentId }))).ok).toBe(true);
    expect((await reload())?.resolvedAt).toBeInstanceOf(Date);
    expect((await updateTicket(ticketId, {}, change({ status: "OPEN", assigneeId: agentId }))).fieldErrors?.status).toBeDefined();
    expect((await updateTicket(ticketId, {}, change({ status: "CLOSED", assigneeId: agentId }))).ok).toBe(true);
    expect((await updateTicket(ticketId, {}, change({ status: "IN_PROGRESS", assigneeId: agentId }))).error).toMatch(/cannot change/);
    expect((await updateTicket(ticketId, {}, change({ status: "OPEN", assigneeId: agentId }))).ok).toBe(true);
    expect((await reload())?.resolvedAt).toBeNull();
  });

  it("lehnt ungültigen Status, unbekanntes Ticket und Zuweisung an normale USER ab", async () => {
    loginAs(agentId, "AGENT");
    expect((await updateTicket(ticketId, {}, change({ status: "HACKED" }))).fieldErrors?.status).toBeDefined();
    expect((await updateTicket(ticketId, {}, change({ assigneeId: bobId, reason: "Test" }))).error).toBe("Invalid assignee.");
    expect(await updateTicket("gibt-es-nicht", {}, change())).toMatchObject({ code: "not_found" });
  });
});
