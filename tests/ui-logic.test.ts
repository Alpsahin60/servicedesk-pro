import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { prisma } from "@/lib/prisma";
import { createTicketSchema, commentSchema } from "@/lib/tickets";
import { createTicket } from "@/app/(app)/tickets/new/actions";
import { describeAudit } from "@/lib/audit-text";
import { formatTicketNumber, nextTicketNumber } from "@/lib/ticket-number";
import { createUser, form, loginAs } from "./helpers";

afterAll(() => prisma.$disconnect());

describe("verständliche Fehlermeldungen (statt roher zod-Texte)", () => {
  const msg = (r: { success: boolean; error?: { issues: { message: string }[] } }) => r.error?.issues.map((i) => i.message).join(" | ") ?? "";

  it("meldet zu kurze und zu lange Eingaben in klarer Sprache", () => {
    const short = createTicketSchema.safeParse({ title: "ab", description: "lang genug hier", impact: "LOW", urgency: "LOW", categoryId: "x" });
    expect(msg(short)).toBe("Please enter at least 3 characters");
    const long = commentSchema.safeParse({ content: "x".repeat(2001) });
    expect(msg(long)).toBe("Please use at most 2000 characters");
    expect(msg(createTicketSchema.safeParse({ title: "Titel", description: "Beschreibung", impact: "GOTT", urgency: "LOW", categoryId: "x" }))).toBe("Please choose one of the available options");
    expect(msg(createTicketSchema.safeParse({}))).not.toMatch(/Invalid input|expected string|Too small/);
  });
});

describe("Formular behält Eingaben nach einem Fehler", () => {
  let userId: string, categoryId: string;
  beforeAll(async () => {
    userId = (await createUser("ui-user@example.test", "USER")).id;
    categoryId = (await prisma.category.create({ data: { name: "UI-Kategorie" } })).id;
  });

  it("gibt bei Validierungsfehlern alle Werte zurück", async () => {
    loginAs(userId, "USER");
    const result = await createTicket({}, form({ title: "ab", description: "Mein Text bleibt", categoryId, impact: "LOW", urgency: "HIGH" }));
    expect(result.fieldErrors?.title).toBeDefined();
    expect(result.values).toEqual({ title: "ab", description: "Mein Text bleibt", categoryId, impact: "LOW", urgency: "HIGH" });
  });

  it("gibt Werte auch bei fachlichen Fehlern zurück (unbekannte Kategorie, verbotene Auswirkung)", async () => {
    loginAs(userId, "USER");
    const base = { title: "Titel passt", description: "Beschreibung passt", categoryId, impact: "MEDIUM", urgency: "MEDIUM" };
    expect((await createTicket({}, form({ ...base, categoryId: "erfunden" }))).values?.title).toBe("Titel passt");
    expect((await createTicket({}, form({ ...base, impact: "HIGH" }))).values?.description).toBe("Beschreibung passt");
  });
});

describe("Ticketnummern", () => {
  it("zählt fortlaufend und eindeutig hoch und zeigt sie lesbar an", async () => {
    const creator = await createUser("ui-num@example.test", "USER");
    const a = await prisma.$transaction(async (tx) => tx.ticket.create({ data: { number: await nextTicketNumber(tx), title: "A", description: "x", creatorId: creator.id } }));
    const b = await prisma.$transaction(async (tx) => tx.ticket.create({ data: { number: await nextTicketNumber(tx), title: "B", description: "x", creatorId: creator.id } }));
    expect(b.number).toBe(a.number! + 1);
    expect(formatTicketNumber({ number: 42, id: "cuid" })).toBe("T-0042");
    expect(formatTicketNumber({ number: null, id: "abcdefghijk" })).toBe("#abcdefgh");
  });
});

describe("Protokolltexte", () => {
  it("beschreiben Ereignisse in Sätzen mit altem und neuem Wert", () => {
    expect(describeAudit("ticket.status_changed", '{"from":"OPEN","to":"IN_PROGRESS"}')).toBe("changed the status from Open to In progress");
    expect(describeAudit("ticket.priority_changed", '{"from":"LOW","to":"URGENT","reason":"Ausfall"}')).toBe("changed the priority from Low to Urgent (Ausfall)");
    expect(describeAudit("ticket.assigned", '{"fromName":"Anna","toName":"Ben","reason":"Fachwissen"}')).toBe("changed the assignee from Anna to Ben (Fachwissen)");
    expect(describeAudit("auth.locked", "{}")).toMatch(/locked out/);
  });
  it("zeigt unbekannte Aktionen und kaputtes JSON ohne Absturz", () => {
    expect(describeAudit("etwas.neues", "kein json")).toBe("etwas.neues");
    expect(describeAudit("tickets.exported", "[1,2]")).toBe("exported  tickets as CSV");
  });
});
