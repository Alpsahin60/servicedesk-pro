import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";

// bcrypt mit Kostenfaktor 12 ist absichtlich langsam.
vi.setConfig({ testTimeout: 60_000 });
import bcrypt from "bcryptjs";
import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { changePassword } from "@/app/(app)/account/actions";
import { createUser as adminCreateUser, updateUser } from "@/app/(app)/admin/actions";
import { getCurrentUser } from "@/lib/session";
import { form, loginAs, logout } from "./helpers";

const oldPw = `old-${randomUUID()}`;
const newPw = `new-${randomUUID()}`;
let userId: string, adminId: string, agentId: string, teamId: string;

beforeAll(async () => {
  userId = (await prisma.user.create({ data: { email: "acc-user@example.test", role: "USER", password: bcrypt.hashSync(oldPw, 4) } })).id;
  adminId = (await prisma.user.create({ data: { email: "acc-admin@example.test", role: "ADMIN" } })).id;
  agentId = (await prisma.user.create({ data: { email: "acc-agent@example.test", role: "AGENT" } })).id;
  teamId = (await prisma.team.create({ data: { name: "Acc-Team" } })).id;
});
afterAll(() => prisma.$disconnect());

describe("changePassword", () => {
  const f = (o: Record<string, string> = {}) =>
    form({ currentPassword: oldPw, newPassword: newPw, confirmPassword: newPw, ...o });

  it("verlangt Anmeldung", async () => {
    logout();
    expect(await changePassword({}, f())).toMatchObject({ code: "unauthorized" });
  });

  it("lehnt zu kurze, nicht übereinstimmende und unveränderte Passwörter ab", async () => {
    loginAs(userId, "USER");
    expect((await changePassword({}, f({ newPassword: "kurz", confirmPassword: "kurz" }))).fieldErrors?.newPassword).toBeDefined();
    expect((await changePassword({}, f({ confirmPassword: `${newPw}x` }))).fieldErrors?.confirmPassword).toBeDefined();
    expect((await changePassword({}, f({ newPassword: oldPw, confirmPassword: oldPw }))).fieldErrors?.newPassword).toBeDefined();
  });

  it("prüft das bisherige Passwort und sperrt nach zu vielen Fehlversuchen", async () => {
    const victim = await prisma.user.create({ data: { email: "acc-victim@example.test", role: "USER", password: bcrypt.hashSync(oldPw, 4) } });
    loginAs(victim.id, "USER");
    for (let i = 0; i < 5; i++) {
      expect((await changePassword({}, f({ currentPassword: `wrong-${randomUUID()}` }))).error).toBe("The current password is wrong.");
    }
    expect((await changePassword({}, f())).error).toMatch(/Too many failed attempts/); // auch das richtige Passwort ist jetzt gesperrt
  });

  it("speichert einen neuen bcrypt-Hash, setzt passwordChangedAt und protokolliert", async () => {
    loginAs(userId, "USER");
    expect(await changePassword({}, f())).toEqual({ ok: true });
    const u = await prisma.user.findUnique({ where: { id: userId } });
    expect(await bcrypt.compare(newPw, u!.password!)).toBe(true);
    expect(u!.password).toMatch(/^\$2[aby]\$12\$/); // Kostenfaktor 12
    expect(u!.passwordChangedAt).toBeInstanceOf(Date);
    expect(await prisma.auditLog.count({ where: { action: "user.password_changed", entityId: userId } })).toBe(1);
  });

  it("macht vor der Änderung angemeldete Sessions ungültig, auch wenn NextAuth das Token erneuert hat", async () => {
    const u = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
    const before = u.passwordChangedAt!.getTime() - 60_000; // angemeldet vor der Änderung
    loginAs(userId, "USER", before);
    expect(await getCurrentUser()).toBeNull();
    loginAs(userId, "USER", u.passwordChangedAt!.getTime() + 1000); // neu angemeldet danach
    expect(await getCurrentUser()).not.toBeNull();
  });
});

describe("Admin-Benutzerverwaltung", () => {
  const pw = `pw-${randomUUID()}`;
  const newUser = (o: Record<string, string> = {}) =>
    form({ name: "Neu Person", email: "neu@example.test", role: "AGENT", teamId, password: pw, ...o });

  it("ist nur für ADMIN erlaubt", async () => {
    loginAs(agentId, "AGENT");
    expect(await adminCreateUser({}, newUser())).toMatchObject({ code: "forbidden" });
    loginAs(userId, "USER");
    expect(await updateUser(agentId, {}, form({ role: "ADMIN", teamId: "" }))).toMatchObject({ code: "forbidden" });
    expect(await prisma.auditLog.count({ where: { action: "access.denied", entity: "admin", actorId: userId } })).toBe(1);
    expect((await prisma.user.findUnique({ where: { id: agentId } }))?.role).toBe("AGENT");
    logout();
    expect(await adminCreateUser({}, newUser())).toMatchObject({ code: "unauthorized" });
  });

  it("legt Benutzer mit gehashtem Passwort an und lehnt Duplikate und schwache Passwörter ab", async () => {
    loginAs(adminId, "ADMIN");
    expect(await adminCreateUser({}, newUser())).toEqual({ ok: true });
    const u = await prisma.user.findUnique({ where: { email: "neu@example.test" } });
    expect(u).toMatchObject({ role: "AGENT", teamId });
    expect(u!.password).not.toContain(pw);
    expect(await bcrypt.compare(pw, u!.password!)).toBe(true);
    expect((await adminCreateUser({}, newUser())).fieldErrors?.email).toBeDefined();
    expect((await adminCreateUser({}, newUser({ email: "x@example.test", password: "kurz" }))).fieldErrors?.password).toBeDefined();
    expect((await adminCreateUser({}, newUser({ email: "y@example.test", role: "ROOT" }))).fieldErrors?.role).toBeDefined();
    expect((await adminCreateUser({}, newUser({ email: "z@example.test", teamId: "erfunden" }))).error).toBe("Unknown team.");
  });

  it("USER bekommen kein Team; Rollenwechsel wird protokolliert", async () => {
    loginAs(adminId, "ADMIN");
    expect((await updateUser(agentId, {}, form({ role: "USER", teamId }))).ok).toBe(true);
    expect((await prisma.user.findUnique({ where: { id: agentId } }))).toMatchObject({ role: "USER", teamId: null });
    expect(await prisma.auditLog.count({ where: { action: "user.updated", entityId: agentId } })).toBe(1);
  });

  it("verhindert, dass sich ein Admin selbst herabstuft (und damit den letzten Admin entfernt)", async () => {
    await prisma.user.deleteMany({ where: { role: "ADMIN", id: { not: adminId } } });
    loginAs(adminId, "ADMIN");
    expect((await updateUser(adminId, {}, form({ role: "AGENT", teamId: "" }))).error).toMatch(/own administrator role/);
    expect((await prisma.user.findUnique({ where: { id: adminId } }))?.role).toBe("ADMIN");
  });
});
