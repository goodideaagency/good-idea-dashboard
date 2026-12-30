import { describe, expect, it } from 'vitest'
import { auditCounts, auditGroups, auditInTab, type AuditRow } from './audit-board'

const row = (id: string, status: string, due: string | null): AuditRow => ({
  id, status, due, href: '', title: id, accountName: 'A', accountHref: '', agencyName: 'G', done: 0, total: 4,
})
const today = '2026-12-30'
const rows = [
  row('late', 'in_progress', '2026-12-28'),
  row('now', 'in_progress', today),
  row('soon', 'in_progress', '2027-01-04'),
  row('resting', 'scheduled', '2026-12-31'),
  row('finished', 'complete', '2026-11-21'),
]

describe('audit board', () => {
  it('counts tiles from open audits only', () => {
    expect(auditCounts(rows, today)).toEqual({ overdue: 1, today: 1, week: 1, prog: 3, sched: 1, done: 1, all: 5 })
  })

  it('keeps each tab to its status', () => {
    expect(rows.filter((r) => auditInTab(r, 'prog')).map((r) => r.id)).toEqual(['late', 'now', 'soon'])
    expect(rows.filter((r) => auditInTab(r, 'done')).map((r) => r.id)).toEqual(['finished'])
  })

  it('groups In Progress, Scheduled, Complete and sorts by date with no date last', () => {
    const g = auditGroups([row('none', 'in_progress', null), ...rows])
    expect(g.map((x) => x.key)).toEqual(['in_progress', 'scheduled', 'complete'])
    expect(g[0].rows.map((r) => r.id)).toEqual(['late', 'now', 'soon', 'none'])
  })
})
