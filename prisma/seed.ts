import { PrismaClient } from '@prisma/client'
import * as bcrypt from 'bcryptjs'
import { randomBytes } from 'node:crypto'

const prisma = new PrismaClient()

async function main() {
  // Demo-Konten mit bekanntem Passwort dürfen nie in Produktion entstehen.
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Seeding mit Demo-Zugangsdaten ist in Produktion gesperrt.')
  }

  // Kein festes Passwort im Code: zufällig erzeugen und einmalig ausgeben (oder SEED_PASSWORD setzen).
  const seedPassword = process.env.SEED_PASSWORD ?? randomBytes(12).toString('base64url')
  const hashedPassword = await bcrypt.hash(seedPassword, 10)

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

  // Create a sample ticket
  await prisma.ticket.create({
    data: {
      title: 'Laptop won\'t turn on',
      description: 'Pressing the power button does nothing. Display is black.',
      priority: 'HIGH',
      status: 'OPEN',
      creatorId: user.id,
      categoryId: hwCategory.id,
    }
  })

  await prisma.ticket.create({
    data: {
      title: 'Cannot access internal wiki',
      description: 'Getting a 403 Forbidden error when trying to access the engineering wiki.',
      priority: 'MEDIUM',
      status: 'IN_PROGRESS',
      creatorId: user.id,
      assigneeId: agent.id,
      categoryId: nwCategory.id,
    }
  })

  await prisma.ticket.create({
    data: {
      title: 'Need Adobe Creative Cloud license',
      description: 'Need access to Photoshop and Illustrator for the marketing project.',
      priority: 'LOW',
      status: 'OPEN',
      creatorId: user.id,
      categoryId: swCategory.id,
    }
  })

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
