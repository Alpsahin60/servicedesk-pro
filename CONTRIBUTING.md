# Contributing

This is a demonstration project; contributions are welcome if they keep its character (small, secure, well tested).

## Setup

See the README: `npm ci`, copy `.env.example` to `.env`, `npx prisma migrate deploy`, `npx prisma db seed`, `npm run dev`.

## Before every commit

```bash
npx tsc --noEmit && npm run lint && npm test && npm run build
```

All four must pass. `npm audit` should report nothing.

## Rules

- **Bug first, test first.** Reproduce a bug with a failing test, then fix it.
- **Access control in one place.** Anything that reads tickets goes through `ticketScope()` (`lib/tickets.ts`). Load users with `select`
  (`lib/selects.ts`), never as a whole row: the password hash would come with it. A test enforces this.
- **Server actions** return typed states (`FormState`), validate every input with zod (ids with `parseId`), check the session via
  `getCurrentUser()` and never trust ids or roles from the client. They do not throw for expected cases.
- **Forms** that contain selects use `useActionForm` (not `action={...}`), because React 19 resets such forms after submit.
- **Constants** live in `lib/domain.ts`. Tickets are created only through `createTicketRecord()`.
- **Audit** every state change with `audit(...)`. Never log typed values, passwords or tokens.
- **Schema changes** need a migration (`prisma migrate dev --name ...`); never `db push` against real data.
- **No secrets in the repository.** Tests create random passwords at run time. Do not commit `.env`, databases or backups.
- Commit messages: Conventional Commits, in English.

## Tests

Vitest runs against a temporary SQLite database built from the migrations. Test files run one after another because they share it.
Interface behaviour is currently checked by hand in a browser (see docs/SECURITY.md, test coverage gaps); component tests are welcome.
