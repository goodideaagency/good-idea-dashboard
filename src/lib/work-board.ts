// The rules behind the Work and Agency tables: which tab a project belongs to, the due-date tiles,
// and how rows are grouped and ordered. Pure functions (no database, no screen), so they are tested
// on their own. The design is in docs/projects/clickup-replacement/design/ (mockups), the status
// model in decisions 0011 and 0012.

import type { TeamProject } from './team-projects'

export type BoardTab = 'prog' | 'sched' | 'all' | 'done'
export type DateFilter = 'any' | 'overdue' | 'today' | 'week' | 'none'
export type GroupKind = 'cs' | 'is' | 'acct'

export const CLIENT_ORDER = ['scoping', 'to_do', 'in_progress', 'ongoing', 'reviewing', 'complete']
// The order the internal groups appear in, as in the mockups: what is being worked on first.
export const INTERNAL_ORDER = ['in_progress', 'to_do', 'scoping', 'reviewing', 'scheduled', 'complete']

// The internal status key, with a sensible fallback if a viewer's role cannot see the internal side.
export function internalKey(p: TeamProject): string {
  return p.internal_status_key ?? (p.client_status_done ? 'complete' : 'to_do')
}

// The date a person works to: the internal due date, else the client one.
export function dueOf(p: TeamProject): string | null {
  return p.internal_due_date ?? p.client_due_date
}

// Open work = not finished (Complete) and not resting (Scheduled).
export function isOpen(p: TeamProject): boolean {
  const k = internalKey(p)
  return k !== 'complete' && k !== 'scheduled'
}

// Our side is done but the agency's project is not closed yet (account managers and admins close it).
export function readyToClose(p: TeamProject): boolean {
  return internalKey(p) === 'complete' && !p.client_status_done
}

export function inTab(p: TeamProject, tab: BoardTab): boolean {
  const k = internalKey(p)
  if (tab === 'prog') return k === 'in_progress'
  if (tab === 'sched') return k === 'scheduled'
  if (tab === 'done') return k === 'complete'
  return true
}

export function addDays(iso: string, n: number): string {
  const [y, m, d] = iso.split('-').map(Number)
  const t = new Date(Date.UTC(y, m - 1, d + n))
  return t.toISOString().slice(0, 10)
}

export function matchesDate(p: TeamProject, f: DateFilter, today: string): boolean {
  if (f === 'any') return true
  const d = dueOf(p)
  if (f === 'none') return d === null
  // the dated filters (and their tiles) only count open work
  if (!isOpen(p) || !d) return false
  if (f === 'overdue') return d < today
  if (f === 'today') return d === today
  return d > today && d <= addDays(today, 7) // 'week'
}

export function tabCounts(items: TeamProject[]): Record<BoardTab, number> {
  const c: Record<BoardTab, number> = { prog: 0, sched: 0, all: items.length, done: 0 }
  for (const p of items) {
    if (inTab(p, 'prog')) c.prog++
    if (inTab(p, 'sched')) c.sched++
    if (inTab(p, 'done')) c.done++
  }
  return c
}

export type Tiles = { overdue: number; today: number; week: number; reviewing: number }

export function tileCounts(items: TeamProject[], today: string): Tiles {
  const t: Tiles = { overdue: 0, today: 0, week: 0, reviewing: 0 }
  for (const p of items) {
    if (matchesDate(p, 'overdue', today)) t.overdue++
    if (matchesDate(p, 'today', today)) t.today++
    if (matchesDate(p, 'week', today)) t.week++
    if (isOpen(p) && internalKey(p) === 'reviewing') t.reviewing++
  }
  return t
}

// A Scheduled item is placed by the day it comes back (5 days before it is due).
function sortDate(p: TeamProject): string | null {
  const d = dueOf(p)
  return d && internalKey(p) === 'scheduled' ? addDays(d, -5) : d
}

// Soonest first, items with no date last, ties by title.
export function byDue(a: TeamProject, b: TeamProject): number {
  const da = sortDate(a)
  const db = sortDate(b)
  if (da && db && da !== db) return da < db ? -1 : 1
  if (da && !db) return -1
  if (!da && db) return 1
  return a.title.localeCompare(b.title, undefined, { sensitivity: 'base' })
}

export type BoardGroup = { key: string; label: string; color: string; projects: TeamProject[] }

export function groupItems(items: TeamProject[], by: GroupKind): BoardGroup[] {
  const map = new Map<string, BoardGroup>()
  for (const p of items) {
    let key: string
    let label: string
    let color: string
    if (by === 'cs') {
      key = p.client_status_key
      label = p.client_status_label
      color = p.client_status_color
    } else if (by === 'is') {
      key = internalKey(p)
      label = p.internal_status_label ?? key
      color = p.internal_status_color ?? 'gray'
    } else {
      key = p.account_id
      label = p.account_name
      color = 'gray'
    }
    let g = map.get(key)
    if (!g) {
      g = { key, label, color, projects: [] }
      map.set(key, g)
    }
    g.projects.push(p)
  }
  const order = by === 'cs' ? CLIENT_ORDER : by === 'is' ? INTERNAL_ORDER : null
  const groups = [...map.values()]
  groups.sort((a, b) => {
    if (!order) return a.label.localeCompare(b.label)
    const ia = order.indexOf(a.key)
    const ib = order.indexOf(b.key)
    return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib)
  })
  for (const g of groups) g.projects.sort(byDue)
  return groups
}

// "Today", "Tomorrow", else the month and day.
export function dueLabel(due: string | null, today: string): string {
  if (!due) return ''
  if (due === today) return 'Today'
  if (due === addDays(today, 1)) return 'Tomorrow'
  const [y, m, d] = due.split('-').map(Number)
  const month = new Date(Date.UTC(y, m - 1, d)).toLocaleString('en-US', { month: 'short', timeZone: 'UTC' })
  return `${month} ${d}`
}

// Everything the tabs and the filter menu can narrow by. Empty lists mean "no filter".
export type BoardFilters = { tab: BoardTab; date: DateFilter; st: string[]; cs: string[]; ow: string[] }

export function ownerOf(p: TeamProject): string | null {
  return p.internal_assignees[0]?.name ?? null
}

export function passes(p: TeamProject, f: BoardFilters, today: string): boolean {
  if (!inTab(p, f.tab) || !matchesDate(p, f.date, today)) return false
  if (f.st.length && !f.st.includes(internalKey(p))) return false
  if (f.cs.length && !f.cs.includes(p.client_status_key)) return false
  if (f.ow.length && !p.internal_assignees.some((a) => f.ow.includes(a.user_id))) return false
  return true
}
