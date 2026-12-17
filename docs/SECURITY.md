# Security log

Scope: the ServiceDesk Pro web application in this repository (a demonstration project).
Everything marked **Test** can be reproduced with `npm test`; **Manual** means it was checked by hand
(on a production build) and is not covered by an automated test. Nothing is listed as fulfilled without one of the two.

Reproduce the baseline: `npm audit`, `npm run lint`, `npx tsc --noEmit`, `npm test`, `npm run build`.

## 1. Threats, measures, evidence

| # | Threat (OWASP) | Measure | Evidence |
| - | --- | --- | --- |
| 1 | Broken access control (A01) | One rule, `ticketScope()`, applied before every ticket query (list, detail, comments, dashboard, exports). Positive role list: an unknown role sees nothing. Foreign and missing tickets give the same real 404. | Test: `ticket-access`, `actions`, `ticket-query`, `security` (export scope), `hardening` (unknown role) |
| 2 | Privilege escalation through forms | Creator, priority, due date, team and number are never read from the form. Only staff change status, impact, urgency and assignee. A requester cannot set company-wide impact. | Test: `actions` |
| 3 | Brute force, credential stuffing (A07) | 5 failures per account in 15 minutes, then a block. A per-IP counter (20) exists only when `TRUST_PROXY` names the number of own reverse proxies; the IP is then read from the right of `X-Forwarded-For`. Without it no IP counter exists, so a spoofed header can neither evade nor trigger a block. | Test: `auth`, `hardening` (spoofed header both ways), `review-fixes` (limiter under flooding) |
| 4 | User enumeration | Same error for unknown account and wrong password; unknown accounts are checked against a dummy hash of the same cost (12). Unknown accounts are not written to the audit log. | Test: same answer. **Not measured:** equal response time is by design only. |
| 5 | Stale or stolen sessions | JWT lifetime 8 h counted from an immutable `loginAt` (not refreshed by NextAuth). Account and role are read from the database on every request, so a deleted or demoted user loses access at once. A password change ends every session started before it. | Test: `session`, `accounts`, `hardening` (callbacks), `security` (proxy gate with forged and garbage tokens) |
| 6 | Second factor | TOTP (RFC 6238) for sign-in. Secret stored AES-256-GCM encrypted; recovery codes stored only as hashes; a time step or recovery code works once (atomic); wrong codes count towards the lockout; `REQUIRE_2FA_STAFF=1` forces staff to enrol and forbids turning it off. | Test: `totp` (official RFC vectors), `two-factor` |
| 7 | Injection (A03) | Prisma parameterized queries; zod validation with length limits on every form field and on ids coming from the client (objects, numbers, filters are rejected); list query parameters sanitized. The only raw SQL is `VACUUM INTO` / `PRAGMA` in `lib/backup.ts` with a bound parameter. | Test: `actions`, `hardening` (ids), `session` (source rules), `backup` |
| 8 | XSS | React escaping, no `dangerouslySetInnerHTML`; CSP with a per-request nonce and `strict-dynamic`, no `unsafe-inline` or `unsafe-eval` in production; no inline styles. | Test: `security` (CSP), `session` (source rule). **Manual:** login, dashboard, ticket creation and the 404 page run without console errors on a production build. |
| 9 | Clickjacking, sniffing, referrer leakage | `frame-ancestors 'none'`, `X-Frame-Options`, `nosniff`, `Referrer-Policy`, `Permissions-Policy`, COOP, CORP, HSTS, no `X-Powered-By`. | Test: `hardening` (config) |
| 10 | CSV / formula injection | Cells starting with `= + - @` TAB CR are prefixed with `'`. | Test: `security`, `time-entries` |
| 11 | Sensitive data exposure (A02) | Password hashes are never selected into pages (`select` everywhere, shared `publicUserSelect`); bcrypt cost 12; TOTP secrets encrypted; no secrets in the repository. | Test: `session` (rule that forbids loading whole users), `hardening` (admin page without hash), `ticket-access` |
| 12 | Abuse and resource use | Hourly limits per user: 20 tickets, 60 comments, 10 exports (tickets and time each). Exports are capped (5000 / 10000 rows) and flag truncation. Cross-site requests to exports are refused. | Test: `actions` (tickets), `hardening` (comments, cross-site), `review-fixes` (ticket exports), `time-entries` (time exports, cross-site). **Manual:** the truncation header. |
| 13 | Vulnerable components (A06) | Dependencies updated; unused packages removed. | `npm audit`: 0 vulnerabilities when this was written |
| 14 | Logging and monitoring (A09) | Append-only audit log: sign-in success, failure, lockout, wrong code; ticket creation, status, priority, impact/urgency, assignment (with reason and category), comments, reopening, time booking; exports; user creation and role change; password and 2FA changes; denied admin access (throttled). Never logged: typed values, passwords, tokens. | Test: `auth`, `actions`, `accounts`, `two-factor`, `review-fixes` |
| 15 | Insecure defaults (A05) | Seeder uses a random password, never prints a chosen one, refuses production. Development servers listen on `127.0.0.1` only. No unused services (the Postgres compose file was removed). | Test: `hardening` (seed). Server binding: package scripts. |
| 16 | CSRF | Server Actions: Next.js origin check (framework). Sign-in: NextAuth CSRF token. Exports: `sec-fetch-site: cross-site` refused. | Test: `hardening` and `time-entries` (cross-site exports). **Manual (independent review):** a foreign origin on actions is rejected. |
| 17 | Unhandled errors becoming HTTP 500 | Actions return typed states (`unauthorized`, `forbidden`, `invalid`, `not_found`, `rate_limited`, `conflict`) and never throw for expected cases. | Test: `session` (source rule), `actions`, `hardening` |
| 18 | Lost updates | Optimistic locking on ticket changes; a conflict never overwrites. | Test: `actions` |
| 19 | Data loss and recovery | Consistent backup (`VACUUM INTO`), verified restore into a temporary database with row-count comparison, retention of 14. | Test: `backup`. See `docs/BACKUP.md`. |

## 2. Residual risks and limits

- **Public demo database in Git history.** The first commit (`03b3509`) contains `prisma/dev.db` with three demo accounts (bcrypt hashes of the former public demo password), three tickets and three categories. It was untracked later but history is public. Removing it needs a history rewrite and force push, which was decided against. Risk is low (demo data); never reuse that password anywhere.
- **Account lockout can be abused.** Five wrong passwords lock a known account for 15 minutes; an attacker can repeat that. The audit log shows it. A progressive delay would be better.
- **Rate limiter is in memory:** per instance, reset on restart. Under a flood it evicts the entries with the fewest failures first, so locked accounts survive, but an attacker who first builds thousands of near-locked entries could still push one out. A shared store is needed for several instances.
- **No password reset.** An administrator can create users but there is no reset flow or email. A forgotten password needs an administrator to act in the database.
- **2FA key dependency.** TOTP secrets are encrypted with a key derived from `NEXTAUTH_SECRET`. Rotating that secret signs everyone out *and* makes stored TOTP secrets unreadable: users must enrol again.
- **Setup key is shown as text** (no QR code, to avoid another dependency).
- **Business hours** use Europe/Zurich with Monday to Friday 08:00 to 17:00; public holidays are not considered.
- **Audit log is append-only by convention** (the code never updates or deletes it), not enforced by the database.
- **SQLite** has no row-level security and no `CHECK` constraints on status, priority or role; the application layer enforces them.
- **Backups are not encrypted.** Treat them like the database.
- **HTTPS is required in production.** The session cookie is `Secure` only when `NEXTAUTH_URL` is an https URL.
- **Test coverage gaps:** there are no component or browser end-to-end tests, only logic tests plus manual browser checks on a production build. Tests share one database and run one file after another; they are not shuffled.
- **Not applicable by design:** tenants, billing, sales pages.

## 3. Development safeguards (not part of the repository)

A local `pre-push` hook of the developer blocks pushes without explicit approval and scans for key patterns. It is not versioned, so a fresh clone does not have it.

## 4. Reporting a vulnerability

Please report suspected vulnerabilities privately, through GitHub's private vulnerability reporting for this repository
(Security tab, "Report a vulnerability") if it is available, otherwise by contacting the owner through the GitHub profile.
Do not open a public issue.
