# Contributing

Developer guide for **ServiceDesk Pro**.

> Documentation convention: this guide is tool-agnostic. No editor- or AI-assistant-specific instructions.

---

## 1. Project Overview

ServiceDesk Pro is a fullstack IT ticket system with role-based access for Admin, Agent, and end-user roles. Tickets carry status, priority, and category metadata; the admin dashboard provides user and category management.

For a feature-level overview, see the project [README.md](./README.md).

---

## 2. Tech Stack

- **Framework:** Next.js 16 (App Router), React 19, TypeScript 5
- **Styling:** Tailwind CSS 4
- **Database:** Prisma 6 (SQLite for local dev, `prisma/dev.db`)
- **Auth:** NextAuth v4 with `@next-auth/prisma-adapter`
- **Password hashing:** bcryptjs
- **Icons:** Lucide

> `react-hook-form` and `zod` are present in `package.json` but not yet used in
> source — they're staged for an upcoming validation pass on the ticket form
> and Server Action. See the README "Status / TODO" section.

---

## 3. Project Structure

```text
app/
  api/auth/[...nextauth]/  # NextAuth handler
  admin/                   # Admin page (read-only users + categories)
  login/                   # Sign-in page
  tickets/                 # List, detail, new (with Server Action)
  layout.tsx               # Root layout (dark mode, fonts, providers)
  page.tsx                 # Dashboard
  providers.tsx            # NextAuth SessionProvider wrapper
  globals.css              # Tailwind v4 base + design tokens
  loading.tsx              # Global loading UI
lib/
  auth.ts                  # NextAuth options (Credentials + Prisma adapter)
  prisma.ts                # Prisma client singleton
prisma/
  schema.prisma            # User, Ticket, Category, Comment, NextAuth tables
  seed.ts                  # Demo account + sample data seeder
types/
  next-auth.d.ts           # Session/User type augmentation
```

> There is currently no `src/` directory and no shared `components/` folder —
> the routes are deliberately small and inline their JSX. A `components/`
> folder will be introduced once a UI element is reused across more than one
> page.

---

## 4. Development Setup

### Prerequisites

- Node.js 20+
- npm 10+

### Install

```bash
npm install
```

### Initialize the local database

```bash
npx prisma db push        # create the SQLite schema
npx prisma db seed        # populate demo accounts and categories
```

The seeder pre-creates three demo accounts (Admin / Agent / User) with a random password printed once (or `SEED_PASSWORD`) — see `prisma/seed.ts`. **These accounts are dev-only; the seeder refuses to run in production.**

### Run

```bash
npm run dev               # http://localhost:3000
```

### Commands

| Command | Description |
|---|---|
| `npm run dev` | Next.js dev server |
| `npm run build` | Production build |
| `npm run start` | Run production build |
| `npm run lint` | ESLint |
| `npx prisma studio` | Browse the local DB |
| `npx prisma migrate dev` | Generate + apply migration |

---

## 5. Coding Conventions

- TypeScript strict mode; avoid `any` unless documented
- Server Components by default; `"use client"` only where interactivity is required
- Route handlers and Server Actions should validate input at the boundary —
  Zod is the intended tool (see "Status / TODO" in the README; not yet wired up)
- Database access goes through the single Prisma client in `lib/prisma.ts`
- Passwords hashed with bcryptjs — never store plaintext
- Tailwind utility-first; shared UI primitives will live in a future
  `components/` directory once duplication justifies it
- Commit messages follow Conventional Commits: `feat:`, `fix:`, `refactor:`, `chore:`, `docs:`, `style:`, `test:`, `perf:`, `security:`

---

## 6. Workflow

- Solo repo, direct commits to `main`
- Run `npm run lint` and `npm run build` before pushing non-trivial changes
- Schema changes go through Prisma migrations (`npx prisma migrate dev --name <change>`), never edit `schema.prisma` without a migration

---

## 7. Architecture Notes

### Auth

NextAuth v4 with the Prisma adapter. Credentials provider verifies hashed passwords. RBAC is enforced via the `role` field on the `User` model; route-level checks happen in the App Router layouts/route handlers.

### Data Layer

Prisma is the only path to the database. Local dev uses SQLite (`prisma/dev.db`). For production, swap the datasource in `schema.prisma` to PostgreSQL / MySQL and run `prisma migrate deploy`.

### Production Hardening Checklist

Before any non-local deployment:

- Replace SQLite with a production-grade database
- Do not run the seeder in production (it already refuses to) and remove all demo accounts
- Set a strong `NEXTAUTH_SECRET` and an https `NEXTAUTH_URL` (secure cookies follow automatically)
- Replace the in-memory login rate limiter (`lib/rate-limit.ts`) with a shared store if you run several instances
- See `docs/SECURITY.md` for the threat list and residual risks

### Next.js Version Note

The pinned Next.js version (16.x) introduces breaking changes compared to older majors — APIs, conventions, and file structure may differ from older tutorials. When in doubt, consult `node_modules/next/dist/docs/` for version-specific guides. See [`AGENTS.md`](./AGENTS.md) for a brief reminder.
