import { describe, it, expect, vi, beforeAll, afterAll } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { prisma } from "@/lib/prisma";

// Session pro Test steuerbar machen; alles andere (Prisma, Seite) ist echt.
const sessionMock = vi.hoisted(() => ({ current: null as unknown }));
vi.mock("next-auth", () => ({
  getServerSession: vi.fn(async () => sessionMock.current),
}));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT:${url}`);
  },
}));

import TicketDetailsPage from "@/app/tickets/[id]/page";

const SECRET_TITLE = "Geheimes Ticket von Alice";
let aliceId: string, bobId: string, agentId: string, ticketId: string;

const loginAs = (id: string, role: string) => {
  sessionMock.current = { user: { id, role, email: `${id}@example.test` } };
};

async function openTicket() {
  const element = await TicketDetailsPage({ params: Promise.resolve({ id: ticketId }) });
  return renderToStaticMarkup(element);
}

beforeAll(async () => {
  const alice = await prisma.user.create({ data: { email: "alice@example.test", role: "USER" } });
  const bob = await prisma.user.create({ data: { email: "bob@example.test", role: "USER" } });
  const agent = await prisma.user.create({ data: { email: "agent@example.test", role: "AGENT" } });
  aliceId = alice.id;
  bobId = bob.id;
  agentId = agent.id;
  const ticket = await prisma.ticket.create({
    data: { title: SECRET_TITLE, description: "Vertraulich", creatorId: aliceId },
  });
  ticketId = ticket.id;
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("Ticket-Detailseite: Zugriffskontrolle (OWASP A01)", () => {
  it("zeigt einem USER das Ticket eines anderen USER nicht", async () => {
    loginAs(bobId, "USER");
    const html = await openTicket();
    expect(html).not.toContain(SECRET_TITLE);
    expect(html).not.toContain("Vertraulich");
    expect(html).toContain("Ticket not found");
  });

  it("zeigt einem USER das eigene Ticket", async () => {
    loginAs(aliceId, "USER");
    expect(await openTicket()).toContain(SECRET_TITLE);
  });

  it("zeigt einem AGENT jedes Ticket", async () => {
    loginAs(agentId, "AGENT");
    expect(await openTicket()).toContain(SECRET_TITLE);
  });
});

describe("Server Action createTicket", () => {
  const form = (extra: Record<string, string> = {}) => {
    const fd = new FormData();
    fd.set("title", "Neu");
    fd.set("description", "Beschreibung");
    fd.set("priority", "LOW");
    fd.set("categoryId", "none");
    for (const [k, v] of Object.entries(extra)) fd.set(k, v);
    return fd;
  };

  it("lehnt Aufrufe ohne Session ab", async () => {
    sessionMock.current = null;
    const { createTicket } = await import("@/app/tickets/new/actions");
    await expect(createTicket(form())).rejects.toThrow("Unauthorized");
  });

  it("setzt den Ersteller aus der Session, nicht aus dem Formular", async () => {
    loginAs(bobId, "USER");
    const { createTicket } = await import("@/app/tickets/new/actions");
    await expect(createTicket(form({ creatorId: aliceId }))).rejects.toThrow("REDIRECT:/tickets");
    const created = await prisma.ticket.findFirst({ where: { title: "Neu" } });
    expect(created?.creatorId).toBe(bobId);
  });
});
