// Recurring work: describing a repeat, checking the repeat form, previewing upcoming dates, and
// reading checklist text. Pure functions, no database. The SAME schedule rules live in the database
// (migration 0030, schedule_next_after); the database is the one that decides, this copy only lets
// the screen preview dates and describe them. work-schedule.test.ts uses the database tests' own
// examples so the two cannot quietly drift apart.

export type CadenceKind = 'weekly' | 'monthly' | 'every_n_days'

export type Repeat = { kind: CadenceKind; interval: number | null; anchor: string } // anchor = YYYY-MM-DD

const DAY_MS = 86_400_000

function parseDate(iso: string): Date {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso)
  if (!m) throw new Error(`Not a date: ${iso}`)
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])))
  if (d.getUTCFullYear() !== Number(m[1]) || d.getUTCMonth() !== Number(m[2]) - 1 || d.getUTCDate() !== Number(m[3])) {
    throw new Error(`Not a real date: ${iso}`)
  }
  return d
}

function fmt(d: Date): string {
  return d.toISOString().slice(0, 10)
}

export function isRealDate(iso: string): boolean {
  try {
    parseDate(iso)
    return true
  } catch {
    return false
  }
}

function lastDayOfMonth(year: number, month0: number): number {
  return new Date(Date.UTC(year, month0 + 1, 0)).getUTCDate()
}

// Nothing repeating falls on a weekend: a Saturday or Sunday date lands on the Monday after. The
// schedule itself does not move.
export function offWeekend(iso: string): string {
  const d = parseDate(iso)
  const day = d.getUTCDay()
  const add = day === 6 ? 2 : day === 0 ? 1 : 0
  return add ? fmt(new Date(d.getTime() + add * DAY_MS)) : iso
}

// The first scheduled date STRICTLY AFTER `after`. Mirrors schedule_next_after() in the database.
export function nextScheduledAfter(r: Repeat, after: string): string {
  return offWeekend(plainNextAfter(r, after))
}

// The first scheduled date ON OR AFTER `from`. Mirrors first_scheduled_on_or_after().
export function firstScheduledOnOrAfter(r: Repeat, from: string): string {
  let plain = plainNextAfter(r, fmt(new Date(parseDate(from).getTime() - 3 * DAY_MS)))
  while (offWeekend(plain) < from) plain = plainNextAfter(r, plain)
  return offWeekend(plain)
}

// The calendar date before weekends are considered.
function plainNextAfter(r: Repeat, after: string): string {
  const anchor = parseDate(r.anchor)
  const a = parseDate(after)
  if (a < anchor) return r.anchor

  if (r.kind === 'weekly' || r.kind === 'every_n_days') {
    const n = r.kind === 'weekly' ? 7 : (r.interval ?? 0)
    if (!Number.isInteger(n) || n < 1) throw new Error('Repeat every N days needs N of at least 1.')
    const days = Math.round((a.getTime() - anchor.getTime()) / DAY_MS)
    return fmt(new Date(anchor.getTime() + (Math.floor(days / n) + 1) * n * DAY_MS))
  }

  const anchorDay = anchor.getUTCDate()
  let k = (a.getUTCFullYear() - anchor.getUTCFullYear()) * 12 + (a.getUTCMonth() - anchor.getUTCMonth())
  for (;;) {
    const first = new Date(Date.UTC(anchor.getUTCFullYear(), anchor.getUTCMonth() + k, 1))
    const day = Math.min(anchorDay, lastDayOfMonth(first.getUTCFullYear(), first.getUTCMonth()))
    const cand = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth(), day))
    if (cand > a) return fmt(cand)
    k += 1
  }
}

// The next `count` scheduled dates on or after `from`.
export function upcomingDates(r: Repeat, from: string, count: number): string[] {
  const out: string[] = []
  let cursor = firstScheduledOnOrAfter(r, from)
  for (let i = 0; i < count; i++) {
    out.push(cursor)
    cursor = nextScheduledAfter(r, cursor)
  }
  return out
}

const WEEKDAY = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

function ordinal(n: number): string {
  const s = ['th', 'st', 'nd', 'rd']
  const v = n % 100
  return n + (s[(v - 20) % 10] ?? s[v] ?? s[0])
}

// "Every week on Monday", "Every month on the 15th", "Every 10 days".
export function describeRepeat(r: Repeat): string {
  const anchor = parseDate(r.anchor)
  if (r.kind === 'weekly') return `Every week on ${WEEKDAY[parseDate(offWeekend(r.anchor)).getUTCDay()]}`
  if (r.kind === 'monthly') {
    const d = anchor.getUTCDate()
    return d >= 29 ? `Every month on the ${ordinal(d)} (the last day of shorter months)` : `Every month on the ${ordinal(d)}`
  }
  const n = r.interval ?? 0
  return n === 1 ? 'Every day' : `Every ${n} days`
}

// ---- the repeat form ----------------------------------------------------------------------
export type RepeatInput = { kind: unknown; interval: unknown; anchor: unknown }
export type RepeatParse = ({ ok: true } & Repeat) | { ok: false; error: string }

export function parseRepeatInput(input: RepeatInput): RepeatParse {
  const kind = input.kind
  if (kind !== 'weekly' && kind !== 'monthly' && kind !== 'every_n_days') {
    return { ok: false, error: 'Pick how often it repeats.' }
  }
  const anchor = typeof input.anchor === 'string' ? input.anchor.trim() : ''
  if (!isRealDate(anchor)) return { ok: false, error: 'Pick the date the schedule starts from.' }

  if (kind !== 'every_n_days') return { ok: true, kind, interval: null, anchor }

  const raw = typeof input.interval === 'string' ? input.interval.trim() : ''
  if (!/^\d{1,3}$/.test(raw)) return { ok: false, error: 'Enter how many days between each one (1 to 365).' }
  const n = Number(raw)
  if (n < 1 || n > 365) return { ok: false, error: 'Enter how many days between each one (1 to 365).' }
  return { ok: true, kind, interval: n, anchor }
}

// ---- checklist text -----------------------------------------------------------------------
export const MAX_CHECKLIST_ITEMS = 100
export const MAX_CHECKLIST_LINE = 500

// One item per line. Blank lines are dropped; a leading "- " or "[ ] " is ignored.
export function parseChecklistLines(text: string): { ok: true; items: string[] } | { ok: false; error: string } {
  const items = text
    .split(/\r?\n/)
    .map((l) => l.replace(/^\s*(?:[-*•]\s+|\[\s?\]\s*)/, '').trim())
    .filter((l) => l.length > 0)
  if (items.length > MAX_CHECKLIST_ITEMS) return { ok: false, error: `A checklist can have up to ${MAX_CHECKLIST_ITEMS} items.` }
  if (items.some((l) => l.length > MAX_CHECKLIST_LINE)) {
    return { ok: false, error: `Each item can be up to ${MAX_CHECKLIST_LINE} characters.` }
  }
  return { ok: true, items }
}

export function checklistProgress(items: { done: boolean }[]): { done: number; total: number } {
  return { done: items.filter((i) => i.done).length, total: items.length }
}
