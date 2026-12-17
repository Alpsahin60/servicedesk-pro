# ServiceDesk Pro

A fullstack IT ticket system built as a **demonstration project** with
**Next.js 16 (App Router)**, **TypeScript**, **Tailwind CSS 4**, **Prisma 6** and **SQLite**.
It shows a security-first implementation of core ITIL practices: incident intake, priority from
impact × urgency, team routing, service-hour deadlines, audit trail and role-based access.

> Demonstration project, not a hosted product. See [docs/SECURITY.md](docs/SECURITY.md) for the
> security log (threats, measures, test evidence, residual risks).

## Features

- **Sign-in** with NextAuth (credentials, JWT sessions of 8 h). Login attempts are rate-limited per
  account and per IP, timing is equalized for unknown accounts, roles are re-checked against the
  database every 5 minutes.
- **Roles** `ADMIN`, `AGENT`, `USER`. Users see only their own tickets; staff see all. One central rule,
  `ticketScope()` in `lib/tickets.ts`, is used by the list, detail page, comments, dashboard and CSV export.
- **Ticket intake** with mandatory category, impact and urgency. The **priority is calculated**
  (ITIL matrix), never chosen freely.
- **Routing**: every category belongs to exactly one team; new tickets are assigned automatically to the
  team member with the fewest active tickets.
- **Deadlines**: due date from priority in business hours (Mon–Fri 08:00–17:00 server time); overdue
  tickets are flagged.
- **Workflow**: validated status transitions, `resolvedAt` tracking, comments with access check.
- **Traceability**: assignment history with mandatory reason (makes the re-routing rate measurable) and an
  append-only audit log.
- **Ticket list** with search, status filter, "assigned to me", pagination and **CSV export**
  (second way to get your data out, protected against spreadsheet formula injection).
- **Dashboard** with real, role-scoped numbers.

## Tech stack

| Area | Choice |
| --- | --- |
| Framework | Next.js 16 (App Router, `proxy.ts`) |
| Language | TypeScript 5, React 19 |
| Styling | Tailwind CSS 4 |
| Database | Prisma 6 + SQLite |
| Auth | NextAuth v4 (Credentials, JWT) |
| Validation | zod |
| Tests | Vitest (real SQLite test database) |

## Getting started

Prerequisites: Node.js 20+ (22 recommended), npm 10+.

```bash
npm ci
cp .env.example .env     # then fill in the values, see below
npx prisma db push       # create the SQLite schema
npx prisma db seed       # demo teams, categories, accounts, sample tickets
npm run dev              # http://localhost:3000
```

`.env` (never committed):

```env
DATABASE_URL="file:./dev.db"
NEXTAUTH_URL="http://localhost:3000"
NEXTAUTH_SECRET=""   # required; generate with: openssl rand -base64 32
TRUST_PROXY=""      # set to 1 only behind your own reverse proxy (enables the per-IP login counter)
```

The seeder creates three demo accounts (`admin@`, `agent@`, `user@example.com`). It **generates a random
password and prints it once**; set `SEED_PASSWORD` to choose your own. It refuses to run with
`NODE_ENV=production`.

## Scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Development server |
| `npm run build` / `npm start` | Production build / run |
| `npm run lint` | ESLint |
| `npm test` | Vitest (creates a throw-away SQLite database, never touches your data) |
| `npx prisma studio` | Browse the database |

## Operations and handover

**Production checklist**

1. Set `NEXTAUTH_URL` (https) and a strong `NEXTAUTH_SECRET` in the environment, not in files.
2. Serve over HTTPS only. The session cookie is marked `Secure` only when `NEXTAUTH_URL` is an https URL; HSTS is sent by the app.
3. Do not run the seeder; create real accounts. Remove all demo accounts.
4. SQLite fits a single instance. For several instances, move to Postgres and replace the in-memory
   login rate limiter (`lib/rate-limit.ts`) with a shared store.
5. Run `npm audit` and `npm test` before every deployment.

**Backup** (the database is one file; stop the app or use SQLite's online backup):

```bash
sqlite3 prisma/dev.db ".backup 'backup-YYYY-MM-DD.db'"
```

**Restore**: stop the app, replace the database file with the backup, start the app.

**Your data stays yours**: tickets can be exported at any time as CSV (button on the ticket list, or
`GET /api/tickets/export`, same filters and permissions as the list).

**Secret rotation**: changing `NEXTAUTH_SECRET` signs out every user. Do this if a leak is suspected.

## Project structure

```
proxy.ts                  CSP with per-request nonce, sign-in gate
app/                      Pages, server actions, API route for CSV export
components/               Forms, badges (client components)
lib/
  auth.ts, session.ts     Authentication, current-user helpers
  tickets.ts              Access scope, validation schemas
  sla.ts                  Priority matrix, business-hour deadlines, status workflow (pure logic)
  assignment.ts, audit.ts Team routing, audit log
  ticket-query.ts, csv.ts List filters, export
prisma/                   Schema and seed
tests/                    Vitest suites
docs/SECURITY.md          Security log
```
