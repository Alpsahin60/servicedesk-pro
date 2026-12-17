"use server"

import { revalidatePath } from "next/cache"
import { prisma } from "@/lib/prisma"
import { getCurrentUser } from "@/lib/session"
import { UNAUTHORIZED, type FormState } from "@/lib/tickets"

export async function markAllRead(): Promise<FormState> {
  const user = await getCurrentUser()
  if (!user) return UNAUTHORIZED
  await prisma.notification.updateMany({ where: { userId: user.id, readAt: null }, data: { readAt: new Date() } })
  revalidatePath("/", "layout")
  return { ok: true }
}
