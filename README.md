# ServiceDesk Pro

A fullstack IT ticket system built as a **demonstration project** with **Next.js 16 (App Router)**, **TypeScript**,
**Tailwind CSS 4**, **Prisma 6** and **SQLite**. It shows a security-first implementation of core ITIL practices:
incident intake, priority from impact and urgency, team routing, service-hour deadlines, an audit trail and role-based access.

> Demonstration project, not a hosted product. The security log with threats, measures, test evidence and
> residual risks is in [docs/SECURITY.md](docs/SECURITY.md).

## Features

- **Sign-in** (NextAuth credentials, JWT, 8 h absolute lifetime), optional **two-factor sign-in (TOTP)** with recovery codes,
  login rate limiting, password change that ends all earlier sessions.
- **Roles** `ADMIN`, `AGENT`, `USER`. Users see only their own tickets, staff see all. One central rule, `ticketScope()`,
  is used by the list, detail, comments, dashboard and exports.
- **Ticket intake** with mandatory category, impact and urgency. The **priority is calculated** (ITIL matrix), never chosen freely.
  Sequential ticket numbers (T-0042).
- **Routing**: each category belongs to one team; new tickets go to the team member with the fewest active tickets.
- **Deadlines**: due date from priority in business hours (Mon-Fri 08:00-17:00, Europe/Zurich); overdue and due-soon views;
  first response and resolution times; a breach is kept even if the due date moves later.
- **Workflow**: validated status transitions, reopening when the requester answers a resolved ticket, optimistic locking
  against lost updates, comments with access check.
- **Traceability**: assignment history with reason category (makes the re-routing rate measurable) and an append-only audit log.
- **Time tracking** per ticket (minutes, note, billable), staff only, with CSV export.
- **Notifications** in the app (email goes through a log-only mailer; nothing is ever sent).
- **Search, filters, sorting, pagination**, CSV export of tickets (the second way to get your data out), mobile layout.
- **Backup, restore and a restore test** (`npm run backup`, `restore`, `backup:verify`), see [docs/BACKUP.md](docs/BACKUP.md).

## Tech stack

| Area | Choice |
| --- | --- |
| Framework | Next.js 16 (App Router, `proxy.ts`) |
| Language | TypeScript 5, React 19 |
| Styling | Tailwind CSS 4 |
| Database | Prisma 6 + SQLite, migrations in `prisma/migrations` |
| Auth | NextAuth v4 (credentials, JWT) + own TOTP (RFC 6238, no extra dependency) |
| Validation | zod |
| Tests | Vitest (real SQLite test database) |

## Getting started

Prerequisites: Node.js 20+ (22 recommended), npm 10+.

```bash
npm ci
cp .env.example .env     # then fill in the values, see below
npx prisma migrate deploy
npx prisma db seed       # demo teams, categories, accounts, sample tickets
npm run dev              # http://127.0.0.1:3000 (listens on the local machine only)
```

`.env` (never committed). Only `NEXTAUTH_SECRET`, `NEXTAUTH_URL` and `DATABASE_URL` are required:

| Variable | Meaning |
| --- | --- |
| `DATABASE_URL` | e.g. `file:./dev.db` |
| `NEXTAUTH_URL` | public URL; an `https://` URL also turns on secure cookies |
| `NEXTAUTH_SECRET` | required; generate with `openssl rand -base64 32` |
| `REQUIRE_2FA_STAFF` | `1` forces staff to set up two-factor sign-in |
| `TRUST_PROXY` | number of your own reverse proxies in front of the app (enables the per-IP login counter); leave empty otherwise |
| `MAIL_TRANSPORT` | only `log` exists (default) |

The seeder creates demo accounts (`admin@`, `agent@`, `user@example.com`, plus two team agents). It **generates a random password
and prints it once**; set `SEED_PASSWORD` to choose your own (it is then not printed). It refuses `NODE_ENV=production`.
All demo data is invented.

## Scripts

| Command | Description |
| --- | --- |
| `npm run dev` / `npm start` | Development / production server, both bound to `127.0.0.1` |
| `npm run build` | Production build |
| `npm run lint`, `npx tsc --noEmit` | Static checks |
| `npm test` | Vitest (creates a throw-away SQLite database from the migrations, never touches your data) |
| `npm run backup`, `restore`, `backup:verify` | Backup, restore, restore test (see docs/BACKUP.md) |

## Operations and handover

1. Set `NEXTAUTH_URL` (https) and a strong `NEXTAUTH_SECRET` in the environment, not in files. Serve over HTTPS only.
2. Do not run the seeder in production. Create real accounts and remove all demo accounts.
3. Apply migrations with `npx prisma migrate deploy` (never `db push` on real data).
4. SQLite fits a single instance. For several instances use a server database and replace the in-memory login limiter.
5. Run `npm audit` and `npm test` before each deployment.
6. Behind a reverse proxy, bind the app to the proxy only and set `TRUST_PROXY` to the number of proxies.
7. Back up regularly and test the restore (`npm run backup:verify`). Backups hold all data: protect them like the database.
8. **Secret rotation:** changing `NEXTAUTH_SECRET` signs everyone out and makes stored two-factor secrets unreadable; users enrol again.
9. **Existing databases created with `db push`:** run `npx prisma migrate resolve --applied 20261218000000_init` once, then use `migrate deploy`.

**Your data stays yours:** tickets and time entries export as CSV at any time (buttons on the ticket list, or
`/api/tickets/export` and `/api/time/export`; same permissions as the list).

## What this project is not

- Not a production system or a service you can subscribe to: no hosting, support or guarantees.
- No multi-tenancy: all users share one set of tickets, separated only by role. Organisations are a plain label for reports.
- No billing, invoices or sales pages. Time entries can be exported; invoicing belongs in a dedicated tool.
- No knowledge base, asset inventory, remote access, chat or AI features. Established tools do these better, and each would widen the attack surface.
- No email intake and no real email sending (a log-only mailer). A safe email intake needs signature checks and real accounts to test against.
- No password reset by email; an administrator sets passwords.

## Project structure

```
proxy.ts                  CSP with per-request nonce, sign-in and admin gate
app/(app)/                Signed-in pages and server actions (dashboard, tickets, notifications, account, admin)
app/api/                  NextAuth, CSV exports
components/               Forms, navigation, badges
lib/
  domain.ts, tickets.ts   Constants, access scope, validation schemas
  sla.ts                  Priority matrix, business hours, status workflow (pure logic)
  ticket-create.ts        One function that creates tickets (app and seed)
  auth.ts, session.ts     Sign-in, current user
  totp.ts, two-factor.ts  Two-factor sign-in
  audit.ts, notify.ts     Audit log, notifications
  backup.ts               Backup and restore
prisma/                   Schema, migrations, seed
tests/                    Vitest suites
docs/                     SECURITY.md, BACKUP.md
```
