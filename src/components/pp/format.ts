// Small text helpers for the team project page: dates the way the mockup writes them.

const BIZ_TZ = 'America/New_York'

export function ordinal(n: number): string {
  const s = ['th', 'st', 'nd', 'rd']
  const v = n % 100
  return n + (s[(v - 20) % 10] ?? s[v] ?? s[0])
}

// "Dec 21": month and day, never the year (the owner's rule for every table and page).
const MON3 = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
export function shortDate(iso: string): string {
  const [, m, d] = iso.split('-').map(Number)
  return `${MON3[m - 1]} ${d}`
}

// "Dec 21", or "Today" / "Tomorrow"; "None" when there is no date.
export function dueWord(due: string | null, today: string): string {
  if (!due) return 'None'
  if (due === today) return 'Today'
  const t = new Date(today + 'T00:00:00Z').getTime() + 86_400_000
  if (new Date(t).toISOString().slice(0, 10) === due) return 'Tomorrow'
  return shortDate(due)
}

export function timeOnly(ts: string): string {
  return new Date(ts).toLocaleTimeString('en-US', { timeZone: BIZ_TZ, hour: 'numeric', minute: '2-digit' })
}

export function dateOnly(ts: string): string {
  return new Date(ts).toLocaleDateString('en-US', { timeZone: BIZ_TZ, month: 'short', day: 'numeric', year: 'numeric' })
}

// The calendar day (Florida time) a timestamp falls on, as YYYY-MM-DD.
export function dayKey(ts: string): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: BIZ_TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ts))
}

// "Today", or "Wednesday, December 16th".
export function dayLabel(key: string, today: string): string {
  if (key === today) return 'Today'
  const [y, m, d] = key.split('-').map(Number)
  const dt = new Date(Date.UTC(y, m - 1, d))
  const wk = dt.toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' })
  const mo = dt.toLocaleDateString('en-US', { month: 'long', timeZone: 'UTC' })
  return `${wk}, ${mo} ${ordinal(d)}`
}

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
export const WEEKDAY_NAMES = WEEKDAYS

// The short form next to a due date: "Monthly · 21st", "Weekly · Fridays", "Every 10 days".
export function shortRepeat(r: { cadence_kind: 'weekly' | 'monthly' | 'every_n_days'; interval_days: number | null; anchor_date: string } | null): string {
  if (!r) return 'Set recurring'
  const [y, m, d] = r.anchor_date.split('-').map(Number)
  const anchor = new Date(Date.UTC(y, m - 1, d))
  // A weekend start day lands on Monday, so that is the day to show.
  const wd = anchor.getUTCDay() === 6 || anchor.getUTCDay() === 0 ? 1 : anchor.getUTCDay()
  if (r.cadence_kind === 'weekly') return `Weekly · ${WEEKDAYS[wd]}s`
  if (r.cadence_kind === 'monthly') return `Monthly · ${d >= 29 ? 'last day' : ordinal(d)}`
  const n = r.interval_days ?? 0
  if (n === 1) return 'Daily'
  if (n > 1 && n % 7 === 0) return n === 7 ? `Weekly · ${WEEKDAYS[wd]}s` : `Every ${n / 7} weeks · ${WEEKDAYS[wd]}s`
  return `Every ${n} days`
}
