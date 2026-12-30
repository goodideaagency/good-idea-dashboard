// The team workspace's project list: types, and the pure rules for filtering, sorting and
// grouping it. No database or network in here, so it is fully unit-tested.
//
// The rows come from the database function `team_project_list()`, which already returns only
// what the signed-in staff member may see (see migration 0027). Nothing here decides access.

import { MANAGED_SERVICES, ONE_TIME_SERVICES, PAID_PROJECTS } from '@/lib/service-catalog'

export type TeamAssignee = { user_id: string; name: string; role: string }

export type TeamProject = {
  id: string
  agency_id: string
  agency_name: string
  account_id: string
  account_name: string
  title: string
  service_key: string | null
  client_status_id: string
  client_status_key: string
  client_status_label: string
  client_status_color: string
  client_status_sort: number
  client_status_done: boolean
  client_due_date: string | null // YYYY-MM-DD
  client_assignee: string | null
  client_assignee_name: string | null
  comments_as_assignee: boolean
  credit_cost: number | null
  // Internal side: null when the viewer's role may not see it.
  internal_status_id: string | null
  internal_status_key: string | null
  internal_status_label: string | null
  internal_status_color: string | null
  internal_due_date: string | null
  internal_assignees: TeamAssignee[]
  created_at: string
  updated_at: string
  closed_at: string | null
  // Added by migration 0034.
  internal_sync_status: boolean
  requested_by_name: string | null
}

export type StatusDef = {
  id: string
  kind: 'client' | 'internal'
  key: string
  label: string
  sort_order: number
  color: string
  is_done: boolean
  active: boolean
}

export type GroupBy = 'status' | 'agency' | 'none'
export type SortBy = 'due' | 'updated' | 'title'

export type ListFilters = {
  agency?: string | null // agency id
  status?: string | null // client status key
  assignee?: string | null // staff user id, or 'me' (resolved by the caller), or 'none' for unassigned
  q?: string | null
  hideDone?: boolean
}

export const GROUP_OPTIONS: { value: GroupBy; label: string }[] = [
  { value: 'status', label: 'Status' },
  { value: 'agency', label: 'Agency' },
  { value: 'none', label: 'No grouping' },
]

export const SORT_OPTIONS: { value: SortBy; label: string }[] = [
  { value: 'due', label: 'Due date' },
  { value: 'updated', label: 'Recently updated' },
  { value: 'title', label: 'Title' },
]

export function parseGroupBy(raw: unknown): GroupBy {
  return raw === 'agency' || raw === 'none' ? raw : 'status'
}

export function parseSortBy(raw: unknown): SortBy {
  return raw === 'updated' || raw === 'title' ? raw : 'due'
}

// Is this person on the project at all (either side)?
export function isAssignedTo(p: TeamProject, userId: string): boolean {
  return p.client_assignee === userId || p.internal_assignees.some((a) => a.user_id === userId)
}

export function filterProjects(
  projects: TeamProject[],
  f: ListFilters,
  meId?: string
): TeamProject[] {
  const q = (f.q ?? '').trim().toLowerCase()
  return projects.filter((p) => {
    if (f.agency && p.agency_id !== f.agency) return false
    if (f.status && p.client_status_key !== f.status) return false
    if (f.hideDone && p.client_status_done) return false
    if (f.assignee) {
      if (f.assignee === 'none') {
        if (p.client_assignee || p.internal_assignees.length > 0) return false
      } else {
        const who = f.assignee === 'me' ? meId : f.assignee
        if (!who || !isAssignedTo(p, who)) return false
      }
    }
    if (q) {
      const hay = `${p.title} ${p.account_name} ${p.agency_name}`.toLowerCase()
      if (!hay.includes(q)) return false
    }
    return true
  })
}

// Earliest of the two due dates a person cares about (client-facing and internal), if any.
export function nextDue(p: TeamProject): string | null {
  const dates = [p.client_due_date, p.internal_due_date].filter((d): d is string => !!d)
  if (dates.length === 0) return null
  return dates.sort()[0]
}

export function sortProjects(projects: TeamProject[], by: SortBy): TeamProject[] {
  const copy = [...projects]
  const byTitle = (a: TeamProject, b: TeamProject) =>
    a.title.localeCompare(b.title, undefined, { sensitivity: 'base' })
  if (by === 'title') return copy.sort(byTitle)
  if (by === 'updated') {
    return copy.sort((a, b) => (a.updated_at < b.updated_at ? 1 : a.updated_at > b.updated_at ? -1 : byTitle(a, b)))
  }
  // Due date: soonest first, projects with no date last, ties by title.
  return copy.sort((a, b) => {
    const da = nextDue(a)
    const db = nextDue(b)
    if (da && db) return da < db ? -1 : da > db ? 1 : byTitle(a, b)
    if (da) return -1
    if (db) return 1
    return byTitle(a, b)
  })
}

export type ProjectGroup = {
  key: string
  label: string
  color: string | null
  projects: TeamProject[]
}

// Group already-filtered, already-sorted projects. Status groups follow the status order
// (Scoping, To Do, ...). Empty status groups are dropped so the page stays short.
export function groupProjects(projects: TeamProject[], by: GroupBy): ProjectGroup[] {
  if (by === 'none') {
    return projects.length ? [{ key: 'all', label: 'All projects', color: null, projects }] : []
  }
  const map = new Map<string, ProjectGroup & { order: number | string }>()
  for (const p of projects) {
    const key = by === 'status' ? p.client_status_key : p.agency_id
    let g = map.get(key)
    if (!g) {
      g = {
        key,
        label: by === 'status' ? p.client_status_label : p.agency_name,
        color: by === 'status' ? p.client_status_color : null,
        order: by === 'status' ? p.client_status_sort : p.agency_name.toLowerCase(),
        projects: [],
      }
      map.set(key, g)
    }
    g.projects.push(p)
  }
  return [...map.values()]
    .sort((a, b) =>
      typeof a.order === 'number' && typeof b.order === 'number'
        ? a.order - b.order
        : String(a.order).localeCompare(String(b.order))
    )
    .map(({ order: _order, ...g }) => {
      void _order
      return g
    })
}

// ---- due dates (business time zone: the company is in Florida) ----

export function todayInBusinessTime(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/New_York',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now)
}

export function isOverdue(due: string | null, today: string): boolean {
  return !!due && due < today
}

// "Dec 18", or "Dec 18, 2027" when it is not this year. Plain text, no time zone surprises.
export function formatDueDate(due: string | null, today: string): string {
  if (!due) return ''
  const [y, m, d] = due.split('-').map(Number)
  if (!y || !m || !d) return due
  const month = new Date(Date.UTC(y, m - 1, d)).toLocaleString('en-US', { month: 'short', timeZone: 'UTC' })
  const thisYear = today.slice(0, 4) === String(y)
  return thisYear ? `${month} ${d}` : `${month} ${d}, ${y}`
}

// ---- status colours -> Tailwind classes ----

const PILL: Record<string, string> = {
  gray: 'bg-gray-100 text-gray-700',
  purple: 'bg-purple-100 text-purple-800',
  blue: 'bg-blue-100 text-blue-800',
  teal: 'bg-teal-100 text-teal-800',
  amber: 'bg-amber-100 text-amber-900',
  green: 'bg-green-100 text-green-800',
  red: 'bg-red-100 text-red-800',
}

export function pillClass(color: string | null | undefined): string {
  return PILL[color ?? 'gray'] ?? PILL.gray
}

// A service's name as agencies see it, for display only. A key that is not in the catalog is tidied up
// instead ("white_label_ppc" -> "White label ppc").
export function serviceLabel(key: string | null): string {
  if (!key) return ''
  const known = [...ONE_TIME_SERVICES, ...MANAGED_SERVICES, ...PAID_PROJECTS].find((s) => s.key === key)
  if (known) return known.label
  const t = key.replace(/[_-]+/g, ' ').trim()
  return t.charAt(0).toUpperCase() + t.slice(1)
}

// "Dec 18, 2026, 12:34 PM" in Florida time, for "posted at" and "last changed" lines.
export function formatDateTime(ts: string): string {
  return new Date(ts).toLocaleString('en-US', {
    timeZone: 'America/New_York',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  })
}

