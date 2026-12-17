// Small, pure helpers for how our emails look in an inbox: the sender name and
// the subject line. Kept free of imports so they are trivial to test.

export const SENDER_NAME = 'Good Idea'

// RESEND_FROM_EMAIL holds a bare address ("notifications@itsgoodidea.com"),
// which inboxes show as just "notifications". Add the display name so people
// see "Good Idea". An address that already has a name ("Name <a@b.com>") is
// left exactly as the owner wrote it.
export function formatFromAddress(from: string): string {
  const f = from.trim()
  return f.includes('<') ? f : `${SENDER_NAME} <${f}>`
}

// Subjects are plain text built partly from user-typed names. Collapse any
// line breaks or runs of whitespace so a name can never break the header.
function oneLine(s: string): string {
  return s.replace(/[\r\n\t]+/g, ' ').replace(/\s{2,}/g, ' ').trim()
}

// "New comment on <task>", "3 updates on <task>", and so on. When clientName is
// given, it leads the task so the recipient knows WHICH client this is about:
// "New comment on Acme Plumbing: PPC Account Audit". If the task's own name
// already contains the client, it is not repeated.
export function summarize(
  category: string,
  items: { taskName: string }[],
  clientName?: string
): string {
  const task = items[0]?.taskName ?? 'a task'
  const client = clientName ? oneLine(clientName) : ''
  const label =
    client && !task.toLowerCase().includes(client.toLowerCase()) ? `${client}: ${task}` : task

  const subject =
    category === 'comment'
      ? items.length === 1
        ? `New comment on ${label}`
        : `${items.length} new comments on ${label}`
      : items.length === 1
        ? `Update on ${label}`
        : `${items.length} updates on ${label}`
  return oneLine(subject)
}
