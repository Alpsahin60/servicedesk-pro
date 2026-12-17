import { labelOf } from "@/components/Badges"

type Details = Record<string, unknown>

const str = (v: unknown) => (typeof v === "string" || typeof v === "number" ? String(v) : "")
const state = (v: unknown) => (v ? labelOf(str(v)) : "none")

function parse(details: string): Details {
  try {
    const value = JSON.parse(details)
    return value && typeof value === "object" ? (value as Details) : {}
  } catch {
    return {}
  }
}

/** Lesbarer Satz statt Maschinenschlüssel (für Aktivitätsliste und Prüfprotokoll). */
export function describeAudit(action: string, detailsJson: string): string {
  const d = parse(detailsJson)
  switch (action) {
    case "ticket.created":
      return `created the ticket (priority ${state(d.priority)})`
    case "ticket.status_changed":
      return `changed the status from ${state(d.from)} to ${state(d.to)}`
    case "ticket.priority_changed":
      return `changed the priority from ${state(d.from)} to ${state(d.to)}${d.reason ? ` (${str(d.reason)})` : ""}`
    case "ticket.triage_changed":
      return `changed impact to ${state(d.impact)} and urgency to ${state(d.urgency)}${d.reason ? ` (${str(d.reason)})` : ""}`
    case "ticket.assigned":
      return `changed the assignee from ${str(d.fromName) || "nobody"} to ${str(d.toName) || "nobody"}${d.reason ? ` (${str(d.reason)})` : ""}`
    case "ticket.reopened_by_comment":
      return "reopened the ticket by replying"
    case "time.added":
      return `booked ${str(d.minutes)} minutes${d.billable ? " (billable)" : ""}`
    case "comment.added":
      return "added a comment"
    case "tickets.exported":
      return `exported ${str(d.count)} tickets as CSV`
    case "time.exported":
      return `exported ${str(d.count)} time entries as CSV`
    case "auth.login_success":
      return "signed in"
    case "auth.login_failed":
      return "failed to sign in"
    case "auth.locked":
      return "was locked out after repeated failed sign-ins"
    case "auth.totp_failed":
      return "entered a wrong authentication code"
    case "user.created":
      return `created a user with the role ${state(d.role)}`
    case "user.updated":
      return `changed a user's role from ${state(d.from)} to ${state(d.to)}`
    case "user.password_changed":
      return "changed the password"
    case "user.totp_enabled":
      return "turned on two-factor authentication"
    case "user.totp_disabled":
      return "turned off two-factor authentication"
    case "access.denied":
      return "was denied access to the admin area"
    case "backup.restore_verified":
      return "verified a restored backup"
    default:
      return action
  }
}
