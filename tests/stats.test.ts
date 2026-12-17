import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { prisma } from "@/lib/prisma";
import { getDashboardStats } from "@/lib/stats";
import { createUser } from "./helpers";

let userA: { id: string }, userB: { id: string }, agent: { id: string };

beforeAll(async () => {
  userA = await createUser("s-a@example.test", "USER");
  userB = await createUser("s-b@example.test", "USER");
  agent = await createUser("s-agent@example.test", "AGENT");
  const t = (creatorId: string, status: string, assigneeId?: string) =>
    ({ title: "T", description: "d", creatorId, status, assigneeId: assigneeId ?? null });
  await prisma.ticket.createMany({
    data: [t(userA.id, "OPEN"), t(userA.id, "IN_PROGRESS", agent.id), t(userA.id, "CLOSED"), t(userB.id, "OPEN"), t(userB.id, "RESOLVED")],
  });
});
afterAll(() => prisma.$disconnect());

describe("getDashboardStats", () => {
  it("zählt für einen USER nur eigene Tickets und verbirgt Mitarbeiter-Kennzahlen", async () => {
    const s = await getDashboardStats({ id: userA.id, role: "USER" });
    expect(s).toEqual({ total: 3, open: 1, inProgress: 1, done: 1, unassigned: null, overdue: 0, dueSoon: 0 });
  });

  it("zählt für Mitarbeiter alle Tickets inkl. nicht zugewiesener offener", async () => {
    const s = await getDashboardStats({ id: agent.id, role: "AGENT" });
    expect(s.total).toBeGreaterThanOrEqual(5);
    expect(s.unassigned).toBeGreaterThanOrEqual(2);
  });
});
