import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { prisma } from "@/lib/prisma";
import TicketDetailsPage from "@/app/(app)/tickets/[id]/page";
import { createUser, loginAs, logout } from "./helpers";

const SECRET_TITLE = "Geheimes Ticket von Alice";
let aliceId: string, bobId: string, agentId: string, ticketId: string;

async function openTicket(id = ticketId) {
  const element = await TicketDetailsPage({ params: Promise.resolve({ id }) });
  return renderToStaticMarkup(element);
}

beforeAll(async () => {
  aliceId = (await createUser("alice@example.test", "USER")).id;
  bobId = (await createUser("bob@example.test", "USER")).id;
  agentId = (await createUser("agent@example.test", "AGENT")).id;
  ticketId = (
    await prisma.ticket.create({ data: { title: SECRET_TITLE, description: "Vertraulich", creatorId: aliceId } })
  ).id;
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

  it("zeigt dieselbe Seite für fremde und nicht existierende Tickets", async () => {
    loginAs(bobId, "USER");
    expect(await openTicket()).toBe(await openTicket("gibt-es-nicht"));
  });

  it("zeigt einem USER das eigene Ticket, aber ohne Verwaltungsfelder", async () => {
    loginAs(aliceId, "USER");
    const html = await openTicket();
    expect(html).toContain(SECRET_TITLE);
    expect(html).not.toContain("Save changes");
  });

  it("zeigt einem AGENT jedes Ticket mit Verwaltungsfeldern", async () => {
    loginAs(agentId, "AGENT");
    const html = await openTicket();
    expect(html).toContain(SECRET_TITLE);
    expect(html).toContain("Save changes");
  });

  it("leitet ohne Anmeldung zum Login um", async () => {
    logout();
    await expect(openTicket()).rejects.toThrow("REDIRECT:/login");
  });

  it("gibt nie einen Passwort-Hash in die Seite aus", async () => {
    const hash = "$2a$10$hashhashhashhashhashhashhashhashhashhashhashhashhashha";
    const owner = await prisma.user.create({ data: { email: "hash@example.test", role: "USER", password: hash } });
    const t = await prisma.ticket.create({ data: { title: "Hash-Test", description: "x", creatorId: owner.id } });
    loginAs(agentId, "AGENT");
    expect(await openTicket(t.id)).not.toContain("$2a$");
  });
});
