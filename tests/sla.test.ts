import { describe, it, expect } from "vitest";
import { LEVELS, addBusinessHours, allowedNextStatuses, canTransition, computePriority, dueAtFor, isOverdue } from "@/lib/sla";

// Lokale Zeit, damit die Tests unabhängig von der Zeitzone des Rechners sind.
const at = (y: number, m: number, d: number, h = 0, min = 0) => new Date(y, m - 1, d, h, min);

describe("computePriority (Auswirkung x Dringlichkeit)", () => {
  it("deckt alle 9 Kombinationen ab und ist monoton", () => {
    const rank = { LOW: 0, MEDIUM: 1, HIGH: 2, URGENT: 3 } as const;
    for (const i of LEVELS) for (const u of LEVELS) {
      const p = computePriority(i, u);
      expect(rank[p]).toBeGreaterThanOrEqual(0);
      if (i !== "HIGH") expect(rank[computePriority("HIGH", u)]).toBeGreaterThanOrEqual(rank[p]);
    }
    expect(computePriority("HIGH", "HIGH")).toBe("URGENT");
    expect(computePriority("LOW", "LOW")).toBe("LOW");
    expect(computePriority("MEDIUM", "MEDIUM")).toBe("MEDIUM");
  });
});

describe("addBusinessHours", () => {
  it("rechnet innerhalb eines Arbeitstags (Mittwoch 10:00 + 4h = 14:00)", () => {
    expect(addBusinessHours(at(2026, 12, 16, 10), 4)).toEqual(at(2026, 12, 16, 14));
  });
  it("springt über die Nacht (Mittwoch 15:00 + 4h = Donnerstag 10:00)", () => {
    expect(addBusinessHours(at(2026, 12, 16, 15), 4)).toEqual(at(2026, 12, 17, 10));
  });
  it("springt über das Wochenende (Freitag 16:00 + 2h = Montag 09:00)", () => {
    expect(addBusinessHours(at(2026, 12, 18, 16), 2)).toEqual(at(2026, 12, 21, 9));
  });
  it("beginnt ausserhalb der Servicezeit am nächsten Arbeitsbeginn (Samstag 12:00 + 1h = Montag 09:00)", () => {
    expect(addBusinessHours(at(2026, 12, 19, 12), 1)).toEqual(at(2026, 12, 21, 9));
    expect(addBusinessHours(at(2026, 12, 16, 6), 1)).toEqual(at(2026, 12, 16, 9));
  });
  it("kennt dueAt je Priorität", () => {
    expect(dueAtFor("URGENT", at(2026, 12, 16, 10))).toEqual(at(2026, 12, 16, 14));
  });
});

describe("isOverdue", () => {
  const now = at(2026, 12, 17, 12);
  it("nur offene Tickets mit abgelaufener Frist sind überfällig", () => {
    expect(isOverdue({ dueAt: at(2026, 12, 17, 9), status: "OPEN" }, now)).toBe(true);
    expect(isOverdue({ dueAt: at(2026, 12, 17, 9), status: "RESOLVED" }, now)).toBe(false);
    expect(isOverdue({ dueAt: at(2026, 12, 17, 15), status: "OPEN" }, now)).toBe(false);
    expect(isOverdue({ dueAt: null, status: "OPEN" }, now)).toBe(false);
  });
});

describe("Statusübergänge", () => {
  it("erlaubt sinnvolle und sperrt unsinnige", () => {
    expect(canTransition("OPEN", "IN_PROGRESS")).toBe(true);
    expect(canTransition("RESOLVED", "IN_PROGRESS")).toBe(true);
    expect(canTransition("CLOSED", "IN_PROGRESS")).toBe(false);
    expect(canTransition("CLOSED", "RESOLVED")).toBe(false);
    expect(canTransition("RESOLVED", "OPEN")).toBe(false);
    expect(canTransition("OPEN", "OPEN")).toBe(true);
    expect(canTransition("OPEN", "KAPUTT")).toBe(false);
    expect(allowedNextStatuses("CLOSED")).toEqual(["CLOSED", "OPEN"]);
  });
});
