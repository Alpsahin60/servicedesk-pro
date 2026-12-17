import { prisma } from "@/lib/prisma";

type Role = "ADMIN" | "AGENT" | "USER";
const g = globalThis as { __testSession?: unknown };

export const loginAs = (id: string, role: Role, loginAt = Date.now()) => {
  g.__testSession = { loginAt, user: { id, role, email: `${id}@example.test` } };
};
export const logout = () => {
  g.__testSession = null;
};

export async function createUser(email: string, role: Role) {
  return prisma.user.create({ data: { email, role } });
}

export function form(values: Record<string, string>) {
  const fd = new FormData();
  for (const [k, v] of Object.entries(values)) fd.set(k, v);
  return fd;
}
