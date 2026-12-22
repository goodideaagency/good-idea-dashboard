// How the notifications page arranges the list: Today, Last 7 days, Older, and the short time
// shown on each row. Pure functions, so they are tested without a screen or a database.
// Days are counted in the business's time zone (Florida), the same as every other date here.

export type FeedGroupKey = 'today' | 'week' | 'older'
export const FEED_GROUPS: { key: FeedGroupKey; label: string }[] = [
  { key: 'today', label: 'Today' },
  { key: 'week', label: 'Last 7 days' },
  { key: 'older', label: 'Older' },
]

const TZ = 'America/New_York'

function dayKey(d: Date): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d)
}

function dayNumber(iso: string): number {
  const [y, m, d] = iso.split('-').map(Number)
  return Math.round(Date.UTC(y, m - 1, d) / 86_400_000)
}

export function feedGroup(ts: string, now: Date = new Date()): FeedGroupKey {
  const age = dayNumber(dayKey(now)) - dayNumber(dayKey(new Date(ts)))
  if (age <= 0) return 'today'
  return age <= 7 ? 'week' : 'older'
}

// "3:16 PM" today, "Yesterday, 4:20 PM" or "Wed, 9:00 AM" this week, "Dec 1, 2026" before that.
export function feedTime(ts: string, now: Date = new Date()): string {
  const d = new Date(ts)
  const time = d.toLocaleTimeString('en-US', { timeZone: TZ, hour: 'numeric', minute: '2-digit' })
  const age = dayNumber(dayKey(now)) - dayNumber(dayKey(d))
  if (age <= 0) return time
  if (age === 1) return `Yesterday, ${time}`
  if (age <= 7) return `${d.toLocaleDateString('en-US', { timeZone: TZ, weekday: 'short' })}, ${time}`
  return d.toLocaleDateString('en-US', { timeZone: TZ, month: 'short', day: 'numeric', year: 'numeric' })
}

export function groupFeed<T extends { created_at: string }>(items: T[], now: Date = new Date()): { key: FeedGroupKey; label: string; items: T[] }[] {
  return FEED_GROUPS.map((g) => ({ ...g, items: items.filter((n) => feedGroup(n.created_at, now) === g.key) })).filter((g) => g.items.length > 0)
}
