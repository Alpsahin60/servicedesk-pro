import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { prisma } from "@/lib/prisma";
import { createTicket } from "@/app/tickets/new/actions";
import { addComment, updateTicket } from "@/app/tickets/[id]/actions";
import { createUser, form, loginAs, logout } from "./helpers";

let aliceId: string, bobId: string, agentId: string, adminId: string, ticketId: string, categoryId: string;

beforeAll(async () => {
  aliceId = (await createUser("a-alice@example.test", "USER")).id;
  bobId = (await createUser("a-bob@example.test", "USER")).id;
  agentId = (await createUser("a-agent@example.test", "AGENT")).id;
  adminId = (await createUser("a-admin@example.test", "ADMIN")).id;
  categoryId = (await prisma.category.create({ data: { name: "Test-Kategorie" } })).id;
  ticketId = (await prisma.ticket.create({ data: { title: "Alices Ticket", description: "x", creatorId: aliceId } })).id;
});

afterAll(async () => {
  await prisma.$disconnect();
});

const valid = { title: "Drucker kaputt", description: "Druckt nichts mehr", priority: "HIGH", categoryId: "none" };

describe("createTicket", () => {
  it("lehnt Aufrufe ohne Session ab", async () => {
    logout();
    await expect(createTicket({}, form(valid))).rejects.toThrow("Unauthorized");
  });

  it("setzt den Ersteller aus der Session, nicht aus dem Formular", async () => {
    loginAs(bobId, "USER");
    await expect(createTicket({}, form({ ...valid, title: "Von Bob", creatorId: aliceId }))).rejects.toThrow(/REDIRECT:\/tickets\//);
    const created = await prisma.ticket.findFirst({ where: { title: "Von Bob" } });
    expect(created?.creatorId).toBe(bobId);
    expect(created?.status).toBe("OPEN");
  });

  it("validiert Titel, Beschreibung und Priorität serverseitig", async () => {
    loginAs(bobId, "USER");
    const short = await createTicket({}, form({ ...valid, title: "ab" }));
    expect(short.fieldErrors?.title).toBeDefined();
    const bad = await createTicket({}, form({ ...valid, priority: "GOTT" }));
    expect(bad.fieldErrors?.priority).toBeDefined();
    const long = await createTicket({}, form({ ...valid, description: "x".repeat(5001) }));
    expect(long.fieldErrors?.description).toBeDefined();
  });

  it("lehnt unbekannte Kategorien ab und akzeptiert bekannte", async () => {
    loginAs(bobId, "USER");
    expect((await createTicket({}, form({ ...valid, categoryId: "erfunden" }))).error).toBe("Unknown category.");
    await expect(createTicket({}, form({ ...valid, title: "Mit Kategorie", categoryId }))).rejects.toThrow(/REDIRECT/);
    expect((await prisma.ticket.findFirst({ where: { title: "Mit Kategorie" } }))?.categoryId).toBe(categoryId);
  });

  it("begrenzt die Anzahl neuer Tickets pro Stunde", async () => {
    const spammer = await createUser("a-spam@example.test", "USER");
    await prisma.ticket.createMany({
      data: Array.from({ length: 20 }, (_, i) => ({ title: `Spam ${i}`, description: "x", creatorId: spammer.id })),
    });
    loginAs(spammer.id, "USER");
    expect((await createTicket({}, form(valid))).error).toMatch(/Too many tickets/);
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
    expect((await addComment(ticketId, {}, form({ content: "Ich mische mit" }))).error).toBe("Ticket not found.");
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
    await expect(addComment(ticketId, {}, form({ content: "hi" }))).rejects.toThrow("Unauthorized");
  });
});

describe("updateTicket", () => {
  const change = (o: Record<string, string> = {}) => form({ status: "IN_PROGRESS", priority: "URGENT", assigneeId: "", ...o });

  it("verbietet USER jede Änderung, auch am eigenen Ticket", async () => {
    loginAs(aliceId, "USER");
    expect((await updateTicket(ticketId, {}, change())).error).toMatch(/not allowed/);
    expect((await prisma.ticket.findUnique({ where: { id: ticketId } }))?.status).toBe("OPEN");
  });

  it("erlaubt AGENT Status, Priorität und Zuweisung zu ändern", async () => {
    loginAs(agentId, "AGENT");
    expect((await updateTicket(ticketId, {}, change({ assigneeId: agentId }))).ok).toBe(true);
    expect(await prisma.ticket.findUnique({ where: { id: ticketId } })).toMatchObject({
      status: "IN_PROGRESS", priority: "URGENT", assigneeId: agentId,
    });
  });

  it("erlaubt ADMIN die Zuweisung aufzuheben", async () => {
    loginAs(adminId, "ADMIN");
    expect((await updateTicket(ticketId, {}, change({ assigneeId: "" }))).ok).toBe(true);
    expect((await prisma.ticket.findUnique({ where: { id: ticketId } }))?.assigneeId).toBeNull();
  });

  it("lehnt ungültigen Status und Zuweisung an normale USER ab", async () => {
    loginAs(agentId, "AGENT");
    expect((await updateTicket(ticketId, {}, change({ status: "HACKED" }))).fieldErrors?.status).toBeDefined();
    expect((await updateTicket(ticketId, {}, change({ assigneeId: bobId }))).error).toBe("Invalid assignee.");
    expect((await updateTicket("gibt-es-nicht", {}, change())).error).toBe("Ticket not found.");
  });
});
