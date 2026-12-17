# Security log

Scope: the ServiceDesk Pro web application in this repository. Status of the checks below is
reproducible with `npm audit`, `npm run lint`, `npx tsc --noEmit`, `npm test` and `npm run build`.

## 1. Threats, measures and evidence

| # | Threat (OWASP) | Measure | Evidence |
| - | --- | --- | --- |
| 1 | **Broken access control** (A01): a user reads or changes another user's ticket via URL, comment, list, search or export | One access rule `ticketScope()` applied before every ticket query; foreign tickets look exactly like missing ones; staff-only actions re-checked on the server | `tests/ticket-access.test.ts`, `tests/actions.test.ts` (comments, updates), `tests/ticket-query.test.ts` (search cannot leak), `tests/security.test.ts` (export scope) |
| 2 | Privilege escalation via forms | Role, creator, priority, due date and team are never read from the form; assignee must be staff | `tests/actions.test.ts` ("nimmt die Priorität nie aus dem Formular", creator from session) |
| 3 | **Brute force / credential stuffing** (A07) | 5 failures per 15 min per account, then block; per-IP counter (20) only behind a trusted proxy (`TRUST_PROXY=1`), because `X-Forwarded-For` is client-controlled and one shared counter would let a stranger lock everyone out; equal response time for unknown accounts | `tests/auth.test.ts` (incl. "no global counter") |
| 4 | User enumeration | Same error and timing for unknown account and wrong password; no demo accounts shown on the login page | `tests/auth.test.ts` |
| 5 | Stale or stolen sessions | JWT lifetime 8 h; **account and role are read from the database on every request** (deleted or demoted users lose access at once); a password change invalidates all earlier sessions; sign-in gate in `proxy.ts` rejects forged or missing tokens | `tests/session.test.ts`, `tests/accounts.test.ts`, `tests/security.test.ts` (forged token, garbage cookie) |
| 6 | **Injection** (A03) | Prisma parameterized queries only; zod validation with length limits on every input; list query parameters sanitized | `tests/actions.test.ts`, `tests/ticket-query.test.ts`, `tests/auth.test.ts` (operator injection in login) |
| 7 | **XSS** | React escaping, no `dangerouslySetInnerHTML`; CSP with per-request nonce, `strict-dynamic`, no `unsafe-inline`/`unsafe-eval` in production | `tests/security.test.ts` (CSP), verified in a browser against a production build: login, dashboard and ticket creation run without CSP violations |
| 8 | Clickjacking, MIME sniffing, referrer leakage | `frame-ancestors 'none'`, `X-Frame-Options`, `nosniff`, `Referrer-Policy`, `Permissions-Policy`, COOP/CORP, HSTS, no `X-Powered-By` | `next.config.ts`, `proxy.ts` (checked with `curl -I`) |
| 9 | **CSV/formula injection** in the export | Cells starting with `= + - @` TAB CR are prefixed with `'` | `tests/security.test.ts` |
| 10 | Sensitive data exposure (A02) | Password hashes are never selected into page or list queries; bcrypt for storage; no secrets in the repository; `.env*` ignored; pre-push hook scans for key patterns | `tests/ticket-access.test.ts` (no hash in page), `tests/ticket-query.test.ts` |
| 11 | Abuse / spam | Per-user hourly limits for tickets (20) and comments (60); export capped at 5000 rows | `tests/actions.test.ts` |
| 12 | Vulnerable components (A06) | All dependencies updated; `npm audit` reports 0 vulnerabilities | `npm audit` |
| 13 | Tampering without trace, missing monitoring (A09) | Append-only audit log: sign-in success/failure/lockout, ticket create/status/priority/assignment (with reason)/comment/export, user create/role change, password change, denied admin access. Failures are logged only for existing accounts and never with typed values (people paste passwords into the email field); no passwords or tokens are ever logged | `tests/actions.test.ts`, `tests/auth.test.ts`, `tests/accounts.test.ts` |
| 14 | Insecure defaults (A05) | Seeder uses a random password and refuses to run in production; Postgres compose file binds to localhost and needs a password from the environment | `prisma/seed.ts`, `docker-compose.yml` |
| 15 | Unhandled errors leaking as HTTP 500 | Server actions return typed states (`unauthorized`, `forbidden`, `invalid`, `not_found`, `rate_limited`) instead of throwing | `tests/session.test.ts` (source rule), `tests/actions.test.ts` |
| 16 | Password hash exposure | Users are always loaded with `select` (`lib/selects.ts`); a test fails if a relation is loaded whole | `tests/session.test.ts` |
| 17 | CSRF | Server Actions use Next.js origin checks; NextAuth CSRF token on sign-in; export is read-only | framework behaviour |

## 2. Residual risks and limits

- **Rate limiter is in memory**: per instance and reset on restart. Multiple instances need a shared store. A per-account lockout can be used to lock a known account out for 15 minutes (denial of service); the audit log shows it.
- **Public demo database in history**: the first commit (`03b3509`) contains `prisma/dev.db` with three demo accounts (bcrypt hashes of the former public demo password), three tickets and three categories. The file was untracked later, but history is public. Removing it would need a history rewrite and force-push, which was decided against. Risk is low (demo data only); do not reuse that password anywhere.
- **Secure cookies need HTTPS**: the session cookie is only marked `Secure` when `NEXTAUTH_URL` is an https URL. Production must use HTTPS.
- **No multi-factor authentication** and no self-service password reset.
- **Business hours use server time**; public holidays are not considered.
- **`style-src` uses the nonce**; browsers that ignore nonces for styles are not supported.
- **Audit log is append-only by convention** (no update/delete code), not by database enforcement.
- **SQLite** has no row-level security; isolation relies on the application layer shown above.
- Findings from a manual penetration test are tracked in the project notes, not here.

## 3. Reporting

Report suspected vulnerabilities privately to the repository owner. Do not open public issues for them.
