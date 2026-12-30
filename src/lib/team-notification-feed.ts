// How the team Notifications page arranges its list. Pure functions, tested without a database.
import { feedGroup, feedTime, FEED_GROUPS, type FeedGroupKey } from './notification-feed'

export type TeamNotifType = 'comment' | 'update' | 'assigned' | 'due' | 'active' | 'status' | 'request' | 'ready' | 'audit'

// Account managers and admins only: the last three.
const EVERYONE: TeamNotifType[] = ['comment', 'update', 'assigned', 'due', 'active', 'status']
const MANAGERS: TeamNotifType[] = ['request', 'ready', 'audit']

export const TYPE_LABEL: Record<TeamNotifType, string> = {
  comment: 'Client comments', update: 'Team updates', assigned: 'Assigned to you', due: 'Due dates',
  active: 'Scheduled work', status: 'Status changes', request: 'New requests', ready: 'Ready to close', audit: 'Audits',
}

export function typesFor(role: 'admin' | 'account_manager' | 'ads_manager'): TeamNotifType[] {
  return role === 'ads_manager' ? EVERYONE : [...EVERYONE, ...MANAGERS]
}

export type NotifRow = {
  id: string
  type: TeamNotifType
  title: string
  body: string | null
  href: string
  actor: string | null
  projectTitle: string
  meta: string
  createdAt: string
  read: boolean
}

export function inTab(r: NotifRow, tab: 'unread' | 'all'): boolean {
  return tab === 'all' || !r.read
}

export function notifGroups(rows: NotifRow[], now: Date): { key: FeedGroupKey; label: string; rows: NotifRow[] }[] {
  return FEED_GROUPS.map((g) => ({ ...g, rows: rows.filter((r) => feedGroup(r.createdAt, now) === g.key) })).filter((g) => g.rows.length > 0)
}

// The time on the right of a row. Older rows show month and day only, like every other date here.
export function notifTime(ts: string, now: Date): string {
  if (feedGroup(ts, now) !== 'older') return feedTime(ts, now)
  return new Date(ts).toLocaleDateString('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric' })
}

// Splits a title so the person's name and the project's name can be shown in semibold.
export function boldParts(title: string, names: (string | null)[]): { text: string; bold: boolean }[] {
  const parts = [{ text: title, bold: false }]
  for (const name of names) {
    if (!name) continue
    const i = parts.findIndex((p) => !p.bold && p.text.includes(name))
    if (i < 0) continue
    const { text } = parts[i]
    const at = text.indexOf(name)
    parts.splice(i, 1,
      { text: text.slice(0, at), bold: false },
      { text: name, bold: true },
      { text: text.slice(at + name.length), bold: false })
  }
  return parts.filter((p) => p.text)
}
