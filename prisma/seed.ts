import { PrismaClient } from '@prisma/client'
import * as bcrypt from 'bcryptjs'
import { BCRYPT_COST } from '../lib/password'
import { randomBytes } from 'node:crypto'
import { createTicketRecord } from '../lib/ticket-create'

const prisma = new PrismaClient()

async function main() {
  // Demo-Konten mit bekanntem Passwort dürfen nie in Produktion entstehen.
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Seeding mit Demo-Zugangsdaten ist in Produktion gesperrt.')
  }

  // Kein festes Passwort im Code: zufällig erzeugen und einmalig ausgeben (oder SEED_PASSWORD setzen).
  const seedPassword = process.env.SEED_PASSWORD ?? randomBytes(12).toString('base64url')
  const hashedPassword = await bcrypt.hash(seedPassword, BCRYPT_COST)

  // Teams: jede Kategorie gehört genau einem Team (automatische Zuweisung).
  const hwTeam = await prisma.team.upsert({ where: { name: 'Hardware Support' }, update: {}, create: { name: 'Hardware Support' } })
  const swTeam = await prisma.team.upsert({ where: { name: 'Software Support' }, update: {}, create: { name: 'Software Support' } })
  const nwTeam = await prisma.team.upsert({ where: { name: 'Network Team' }, update: {}, create: { name: 'Network Team' } })

  // Create an Admin
  await prisma.user.upsert({
    where: { email: 'admin@example.com' },
    update: { password: hashedPassword },
    create: {
      email: 'admin@example.com',
      name: 'Admin User',
      password: hashedPassword,
      role: 'ADMIN',
    },
  })

  // Create an Agent
  await prisma.user.upsert({
    where: { email: 'agent@example.com' },
    update: { password: hashedPassword },
    create: {
      email: 'agent@example.com',
      name: 'Agent Smith',
      password: hashedPassword,
      role: 'AGENT',
      teamId: nwTeam.id,
    },
  })

  // Je Team ein Mitarbeiter, damit die automatische Zuweisung für jede Kategorie greift.
  for (const [email, name, teamId] of [
    ['hardware@example.com', 'Hannah Hardware', hwTeam.id],
    ['software@example.com', 'Sam Software', swTeam.id],
  ] as const) {
    await prisma.user.upsert({
      where: { email },
      update: { password: hashedPassword },
      create: { email, name, password: hashedPassword, role: 'AGENT', teamId },
    })
  }

  // Create a Regular User
  const user = await prisma.user.upsert({
    where: { email: 'user@example.com' },
    update: { password: hashedPassword },
    create: {
      email: 'user@example.com',
      name: 'Regular User',
      password: hashedPassword,
      role: 'USER',
    },
  })

  // Create Categories
  const hwCategory = await prisma.category.upsert({
    where: { name: 'Hardware' },
    update: { teamId: hwTeam.id },
    create: { teamId: hwTeam.id, name: 'Hardware', description: 'Issues with physical devices' },
  })

  const swCategory = await prisma.category.upsert({
    where: { name: 'Software' },
    update: { teamId: swTeam.id },
    create: { teamId: swTeam.id, name: 'Software', description: 'Issues with applications or OS' },
  })

  const nwCategory = await prisma.category.upsert({
    where: { name: 'Network' },
    update: { teamId: nwTeam.id },
    create: { teamId: nwTeam.id, name: 'Network', description: 'Connectivity problems' },
  })

  // Beispiel-Tickets nur anlegen, wenn es noch keine gibt (wiederholbar). Dieselbe Funktion wie in der App:
  // Nummer, Priorität aus der Matrix, Frist, Team, Zuweisung samt Verlauf und Protokoll.
  if ((await prisma.ticket.count()) === 0) {
    const samples = [
      { title: "Laptop won't turn on", description: 'Pressing the power button does nothing. Display is black.', impact: 'MEDIUM', urgency: 'HIGH', category: hwCategory },
      { title: 'Cannot access internal wiki', description: 'Getting a 403 Forbidden error when trying to access the engineering wiki.', impact: 'LOW', urgency: 'MEDIUM', category: nwCategory, status: 'IN_PROGRESS' },
      { title: 'Need Adobe Creative Cloud license', description: 'Need access to Photoshop and Illustrator for the marketing project.', impact: 'LOW', urgency: 'LOW', category: swCategory },
    ] as const
    for (const sample of samples) {
      await prisma.$transaction((tx) =>
        createTicketRecord(tx, {
          creatorId: user.id,
          title: sample.title,
          description: sample.description,
          impact: sample.impact,
          urgency: sample.urgency,
          categoryId: sample.category.id,
          ...('status' in sample ? { status: sample.status } : {}),
        }),
      )
    }
  }

  // Nur ein selbst erzeugtes Passwort wird angezeigt. Ein per SEED_PASSWORD gewähltes gehört dem Benutzer und landet nicht in Logs.
  console.log(process.env.SEED_PASSWORD ? 'Database seeded with the password from SEED_PASSWORD.' : `Database seeded! Demo password (shown once): ${seedPassword}`)
}

main()
  .catch((e) => {
    console.error(e)
    process.exit(1)
  })
  .finally(async () => {
    await prisma.$disconnect()
  })
