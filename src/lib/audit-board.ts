// The rules behind the Audits table (docs/projects/clickup-replacement/design, audits mockup).
// Pure functions, so they are tested on their own.

import { addDays, INTERNAL_ORDER, type BoardTab, type DateFilter } from './work-board'

export type AuditRow = {
  id: string
  href: string
  title: string
  accountName: string
  accountHref: string
  agencyName: string
  status: string // internal status key
  done: number
  total: number
  due: string | null
}

export const AUDIT_STATUSES = ['in_progress', 'scheduled', 'complete']

// Open = waiting on someone now: not resting (Scheduled) and not finished.
export function auditOpen(r: AuditRow): boolean {
  return r.status !== 'scheduled' && r.status !== 'complete'
}

export function auditInTab(r: AuditRow, tab: BoardTab): boolean {
  if (tab === 'prog') return r.status === 'in_progress'
  if (tab === 'sched') return r.status === 'scheduled'
  if (tab === 'done') return r.status === 'complete'
  return true
}

export function auditMatchesDate(r: AuditRow, f: DateFilter, today: string): boolean {
  if (f === 'any') return true
  if (f === 'none') return r.due === null
  if (!auditOpen(r) || !r.due) return false
  if (f === 'overdue') return r.due < today
  if (f === 'today') return r.due === today
  return r.due > today && r.due <= addDays(today, 7)
}

export function auditCounts(rows: AuditRow[], today: string) {
  const n = (test: (r: AuditRow) => boolean) => rows.filter(test).length
  return {
    overdue: n((r) => auditMatchesDate(r, 'overdue', today)),
    today: n((r) => auditMatchesDate(r, 'today', today)),
    week: n((r) => auditMatchesDate(r, 'week', today)),
    prog: n((r) => auditInTab(r, 'prog')),
    sched: n((r) => auditInTab(r, 'sched')),
    done: n((r) => auditInTab(r, 'done')),
    all: rows.length,
  }
}

// Grouped by status, soonest first. A Scheduled audit is placed by the day it comes back.
export function auditGroups(rows: AuditRow[]): { key: string; rows: AuditRow[] }[] {
  const when = (r: AuditRow) => (r.due && r.status === 'scheduled' ? addDays(r.due, -5) : r.due) ?? '9999-12-31'
  return INTERNAL_ORDER.map((key) => ({
    key,
    rows: rows
      .filter((r) => r.status === key)
      .sort((a, b) => when(a).localeCompare(when(b)) || a.title.localeCompare(b.title) || a.accountName.localeCompare(b.accountName)),
  })).filter((g) => g.rows.length > 0)
}
