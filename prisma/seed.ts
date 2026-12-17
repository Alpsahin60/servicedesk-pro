import { PrismaClient } from '@prisma/client'
import * as bcrypt from 'bcryptjs'
import { BCRYPT_COST } from '../lib/password'
import { randomBytes } from 'node:crypto'
import { computePriority, dueAtFor } from '../lib/sla'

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
    update: {},
    create: {
      email: 'admin@example.com',
      name: 'Admin User',
      password: hashedPassword,
      role: 'ADMIN',
    },
  })

  // Create an Agent
  const agent = await prisma.user.upsert({
    where: { email: 'agent@example.com' },
    update: {},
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
      update: {},
      create: { email, name, password: hashedPassword, role: 'AGENT', teamId },
    })
  }

  // Create a Regular User
  const user = await prisma.user.upsert({
    where: { email: 'user@example.com' },
    update: {},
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

  // Beispiel-Tickets: Priorität, Frist und Team werden mit derselben Logik berechnet wie in der App,
  // und das Seeden ist wiederholbar (kein doppeltes Anlegen).
  const samples = [
    { title: "Laptop won't turn on", description: 'Pressing the power button does nothing. Display is black.', impact: 'MEDIUM', urgency: 'HIGH', status: 'OPEN', category: hwCategory, assigneeId: null },
    { title: 'Cannot access internal wiki', description: 'Getting a 403 Forbidden error when trying to access the engineering wiki.', impact: 'LOW', urgency: 'MEDIUM', status: 'IN_PROGRESS', category: nwCategory, assigneeId: agent.id },
    { title: 'Need Adobe Creative Cloud license', description: 'Need access to Photoshop and Illustrator for the marketing project.', impact: 'LOW', urgency: 'LOW', status: 'OPEN', category: swCategory, assigneeId: null },
  ] as const
  for (const sample of samples) {
    const exists = await prisma.ticket.findFirst({ where: { title: sample.title, creatorId: user.id }, select: { id: true } })
    if (exists) continue
    const priority = computePriority(sample.impact, sample.urgency)
    const last = await prisma.ticket.aggregate({ _max: { number: true } })
    await prisma.ticket.create({
      data: {
        number: (last._max.number ?? 0) + 1,
        title: sample.title,
        description: sample.description,
        searchText: `${sample.title} ${sample.description}`.toLocaleLowerCase('de-CH'),
        impact: sample.impact,
        urgency: sample.urgency,
        priority,
        status: sample.status,
        dueAt: dueAtFor(priority, new Date()),
        creatorId: user.id,
        assigneeId: sample.assigneeId,
        categoryId: sample.category.id,
        teamId: sample.category.teamId,
      },
    })
  }

  console.log('Database seeded! Demo password (shown once):', seedPassword)
}

main()
  .catch((e) => {
    console.error(e)
    process.exit(1)
  })
  .finally(async () => {
    await prisma.$disconnect()
  })
