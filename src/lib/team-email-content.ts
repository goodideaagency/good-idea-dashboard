// What a team email says. Pure, so it is easy to test.

export type QueuedEmail = {
  notification_id: string
  user_id: string
  email: string | null
  team_type: 'request' | 'comment' | 'assigned' | 'due'
  title: string
  body: string | null
  url: string | null
  project_id: string
  source_id: string | null
  account_name: string
  agency_name: string
}

// A new order already emails every admin address ("New Credit Project: ..."), so those people do not
// get a second email about it. A reopened project (it carries a source) has no other email.
export function alreadyEmailed(row: QueuedEmail, adminEmails: Set<string>): boolean {
  return row.team_type === 'request' && !row.source_id && adminEmails.has((row.email ?? '').toLowerCase())
}

// Several alerts for one person about one project become one email.
export function groupEmails(rows: QueuedEmail[]): QueuedEmail[][] {
  const groups = new Map<string, QueuedEmail[]>()
  for (const row of rows) {
    const key = `${row.user_id}:${row.project_id}`
    groups.set(key, [...(groups.get(key) ?? []), row])
  }
  return [...groups.values()]
}

const PRIORITY = ['request', 'comment', 'assigned', 'due']

export function teamEmailContent(rows: QueuedEmail[]): { subject: string; details: string[]; path: string } {
  const ordered = [...rows].sort((a, b) => PRIORITY.indexOf(a.team_type) - PRIORITY.indexOf(b.team_type))
  const [lead, ...rest] = ordered
  const named = lead.title.toLowerCase().includes(lead.account_name.toLowerCase())
  const subject = (named ? lead.title : `${lead.title} - ${lead.account_name}`).replace(/\s+/g, ' ').trim()
  const details = [
    ...(lead.body ? [`"${lead.body}"`] : []),
    ...rest.map((r) => (r.body ? `${r.title}: "${r.body}"` : r.title)),
    `${lead.account_name} · ${lead.agency_name}`,
  ]
  return { subject, details, path: lead.url ?? `/team/projects/${lead.project_id}` }
}
