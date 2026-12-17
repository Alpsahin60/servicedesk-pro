import { describe, it, expect } from "vitest";
import { LEVELS, addBusinessHours, allowedNextStatuses, canTransition, computePriority, dueAtFor, isOverdue, type Level } from "@/lib/sla";
import { formatDateTime } from "@/lib/format";

// Alle Zeiten als absolute UTC-Zeitpunkte: die Tests gelten damit in jeder Zeitzone des Rechners.
// Schweiz: Winterzeit = UTC+1, Sommerzeit = UTC+2 (Wechsel am 28.03.2027).
const utc = (iso: string) => new Date(iso);

describe("computePriority (ITIL-Matrix, alle 9 Felder)", () => {
  const expected: Record<Level, Record<Level, string>> = {
    HIGH: { HIGH: "URGENT", MEDIUM: "HIGH", LOW: "MEDIUM" },
    MEDIUM: { HIGH: "HIGH", MEDIUM: "MEDIUM", LOW: "LOW" },
    LOW: { HIGH: "MEDIUM", MEDIUM: "LOW", LOW: "LOW" },
  };
  for (const impact of LEVELS) for (const urgency of LEVELS) {
    it(`${impact} x ${urgency} = ${expected[impact][urgency]}`, () => {
      expect(computePriority(impact, urgency)).toBe(expected[impact][urgency]);
    });
  }
  it("ist in beiden Richtungen monoton", () => {
    const rank = { LOW: 0, MEDIUM: 1, HIGH: 2, URGENT: 3 } as const;
    const order = ["LOW", "MEDIUM", "HIGH"] as const;
    for (let i = 0; i < 2; i++) for (const other of order) {
      expect(rank[computePriority(order[i + 1], other)]).toBeGreaterThanOrEqual(rank[computePriority(order[i], other)]);
      expect(rank[computePriority(other, order[i + 1])]).toBeGreaterThanOrEqual(rank[computePriority(other, order[i])]);
    }
  });
});

describe("addBusinessHours (Europe/Zurich)", () => {
  it("rechnet im Arbeitstag: Mi 16.12.2026 10:00 MEZ + 4h = 14:00 MEZ", () => {
    expect(addBusinessHours(utc("2026-12-16T09:00:00Z"), 4)).toEqual(utc("2026-12-16T13:00:00Z"));
  });
  it("springt über die Nacht: Mi 15:00 MEZ + 4h = Do 10:00 MEZ", () => {
    expect(addBusinessHours(utc("2026-12-16T14:00:00Z"), 4)).toEqual(utc("2026-12-17T09:00:00Z"));
  });
  it("springt über das Wochenende: Fr 16:00 MEZ + 2h = Mo 09:00 MEZ", () => {
    expect(addBusinessHours(utc("2026-12-18T15:00:00Z"), 2)).toEqual(utc("2026-12-21T08:00:00Z"));
  });
  it("beginnt ausserhalb der Servicezeit am nächsten Arbeitsbeginn", () => {
    expect(addBusinessHours(utc("2026-12-19T11:00:00Z"), 1)).toEqual(utc("2026-12-21T08:00:00Z")); // Samstag
    expect(addBusinessHours(utc("2026-12-16T05:00:00Z"), 1)).toEqual(utc("2026-12-16T08:00:00Z")); // 06:00 MEZ
  });
  it("hängt nicht von der Serverzeitzone ab: 08:30 MEZ zählt schon als Servicezeit", () => {
    expect(addBusinessHours(utc("2026-12-21T07:30:00Z"), 1)).toEqual(utc("2026-12-21T08:30:00Z")); // Mo 08:30 -> 09:30 MEZ
  });
  it("beachtet die Sommerzeit: Fr 26.03.2027 16:00 MEZ + 2h = Mo 29.03.2027 09:00 MESZ", () => {
    expect(addBusinessHours(utc("2027-03-26T15:00:00Z"), 2)).toEqual(utc("2027-03-29T07:00:00Z"));
  });
  it("rechnet im Sommer: Mo 05.07.2027 15:00 MESZ + 3h = Di 09:00 MESZ", () => {
    expect(addBusinessHours(utc("2027-07-05T13:00:00Z"), 3)).toEqual(utc("2027-07-06T07:00:00Z"));
  });
  it("kennt dueAt je Priorität (URGENT = 4 Arbeitsstunden)", () => {
    expect(dueAtFor("URGENT", utc("2026-12-16T09:00:00Z"))).toEqual(utc("2026-12-16T13:00:00Z"));
  });
});

describe("formatDateTime (immer Schweizer Zeit)", () => {
  it("zeigt Winter- und Sommerzeit korrekt", () => {
    expect(formatDateTime(utc("2026-12-17T23:30:00Z"))).toContain("18.12.2026"); // 00:30 MEZ am Folgetag
    expect(formatDateTime(utc("2027-07-01T10:00:00Z"))).toContain("12:00");
  });
});

describe("isOverdue", () => {
  const now = utc("2026-12-17T11:00:00Z");
  it("nur offene Tickets mit abgelaufener Frist sind überfällig", () => {
    expect(isOverdue({ dueAt: utc("2026-12-17T08:00:00Z"), status: "OPEN" }, now)).toBe(true);
    expect(isOverdue({ dueAt: utc("2026-12-17T08:00:00Z"), status: "RESOLVED" }, now)).toBe(false);
    expect(isOverdue({ dueAt: utc("2026-12-17T14:00:00Z"), status: "OPEN" }, now)).toBe(false);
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
