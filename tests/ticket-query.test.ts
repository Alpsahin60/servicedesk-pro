import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { prisma } from "@/lib/prisma";
import { PAGE_SIZE, listTickets, parseTicketQuery, ticketHref } from "@/lib/ticket-query";
import { createUser } from "./helpers";

let ownerId: string, otherId: string, agentId: string;

beforeAll(async () => {
  ownerId = (await createUser("q-owner@example.test", "USER")).id;
  otherId = (await createUser("q-other@example.test", "USER")).id;
  agentId = (await createUser("q-agent@example.test", "AGENT")).id;
  await prisma.ticket.createMany({
    data: [
      ...Array.from({ length: PAGE_SIZE + 3 }, (_, i) => ({ title: `Mein Ticket ${i}`, description: "d", creatorId: ownerId })),
      { title: "Netzwerk fällt aus", description: "WLAN weg", creatorId: ownerId, status: "CLOSED", priority: "URGENT" },
      { title: "Fremdes Netzwerk-Ticket", description: "gehört anderem", creatorId: otherId },
      { title: "Mir zugewiesen", description: "d", creatorId: otherId, assigneeId: agentId },
    ],
  });
});
afterAll(() => prisma.$disconnect());

const parse = (o: Record<string, string> = {}) => parseTicketQuery(o);

describe("parseTicketQuery", () => {
  it("verwirft ungültige Werte statt zu scheitern", () => {
    const q = parse({ status: "HACK", priority: "x", page: "-5", mine: "2", q: "a".repeat(500) });
    expect(q).toMatchObject({ status: undefined, priority: undefined, page: 1, mine: undefined, q: "" });
    expect(parse({ page: "abc" }).page).toBe(1);
  });
});

describe("listTickets", () => {
  it("zeigt einem USER nie fremde Tickets, auch nicht per Suche (OWASP A01)", async () => {
    const r = await listTickets({ id: ownerId, role: "USER" }, parse({ q: "Fremdes" }));
    expect(r.total).toBe(0);
    const all = await listTickets({ id: ownerId, role: "USER" }, parse({ q: "Netzwerk" }));
    expect(all.tickets.map((t) => t.title)).toEqual(["Netzwerk fällt aus"]);
  });

  it("teilt in Seiten auf und kappt zu grosse Seitenzahlen", async () => {
    const user = { id: ownerId, role: "USER" as const };
    const first = await listTickets(user, parse());
    expect(first.tickets).toHaveLength(PAGE_SIZE);
    expect(first.pageCount).toBe(2);
    const last = await listTickets(user, parse({ page: "9999" }));
    expect(last.page).toBe(2);
    expect(last.tickets.length).toBe(first.total - PAGE_SIZE);
  });

  it("filtert nach Status und Priorität", async () => {
    const r = await listTickets({ id: ownerId, role: "USER" }, parse({ status: "CLOSED", priority: "URGENT" }));
    expect(r.total).toBe(1);
  });

  it("'mine' wirkt nur für Mitarbeiter", async () => {
    const staff = await listTickets({ id: agentId, role: "AGENT" }, parse({ mine: "1" }));
    expect(staff.tickets.map((t) => t.title)).toEqual(["Mir zugewiesen"]);
    const asUser = await listTickets({ id: otherId, role: "USER" }, parse({ mine: "1" }));
    expect(asUser.total).toBe(2); // Filter ignoriert, nur eigene Tickets
  });

  it("lädt keine Passwort-Felder", async () => {
    const r = await listTickets({ id: agentId, role: "AGENT" }, parse());
    expect(JSON.stringify(r.tickets)).not.toContain("password");
  });
});

describe("ticketHref", () => {
  it("behält Filter bei und ersetzt einzelne Werte", () => {
    expect(ticketHref(parse({ q: "wlan", status: "OPEN", page: "3" }), { page: "4" })).toBe("/tickets?q=wlan&status=OPEN&page=4");
    expect(ticketHref(parse({ status: "OPEN" }), { status: undefined })).toBe("/tickets");
  });
});
