import { describe, expect, it } from 'vitest'
import type { TeamProject } from './team-projects'
import {
  addDays, byDue, dueLabel, groupItems, inTab, isOpen, matchesDate, passes, readyToClose, tabCounts, tileCounts,
} from './work-board'

function p(over: Partial<TeamProject>): TeamProject {
  return {
    id: 'x', agency_id: 'ag', agency_name: 'Agency', account_id: 'ac', account_name: 'Client', title: 'Job',
    service_key: null, client_status_id: 'c', client_status_key: 'in_progress', client_status_label: 'In Progress',
    client_status_color: 'green', client_status_sort: 30, client_status_done: false, client_due_date: null,
    client_assignee: null, client_assignee_name: null, comments_as_assignee: false, credit_cost: null,
    internal_status_id: 'i', internal_status_key: 'in_progress', internal_status_label: 'In Progress',
    internal_status_color: 'green', internal_due_date: null, internal_assignees: [], created_at: '', updated_at: '',
    closed_at: null, internal_sync_status: false, requested_by_name: null, ...over,
  }
}
const TODAY = '2026-12-18'

describe('tabs', () => {
  it('puts each project in the tab for its internal status', () => {
    expect(inTab(p({}), 'prog')).toBe(true)
    expect(inTab(p({ internal_status_key: 'scheduled' }), 'sched')).toBe(true)
    expect(inTab(p({ internal_status_key: 'complete' }), 'done')).toBe(true)
    expect(inTab(p({ internal_status_key: 'to_do' }), 'prog')).toBe(false)
    expect(inTab(p({ internal_status_key: 'to_do' }), 'all')).toBe(true)
  })
  it('counts tabs', () => {
    const c = tabCounts([p({}), p({ internal_status_key: 'scheduled' }), p({ internal_status_key: 'complete' })])
    expect(c).toEqual({ prog: 1, sched: 1, all: 3, done: 1 })
  })
})

describe('open work and due dates', () => {
  it('treats Scheduled and Complete as not open', () => {
    expect(isOpen(p({}))).toBe(true)
    expect(isOpen(p({ internal_status_key: 'scheduled' }))).toBe(false)
    expect(isOpen(p({ internal_status_key: 'complete' }))).toBe(false)
  })
  it('matches date filters on open work only', () => {
    expect(matchesDate(p({ internal_due_date: '2026-12-17' }), 'overdue', TODAY)).toBe(true)
    expect(matchesDate(p({ internal_due_date: TODAY }), 'today', TODAY)).toBe(true)
    expect(matchesDate(p({ internal_due_date: '2026-12-25' }), 'week', TODAY)).toBe(true)
    expect(matchesDate(p({ internal_due_date: '2026-12-26' }), 'week', TODAY)).toBe(false)
    expect(matchesDate(p({ internal_due_date: '2026-12-17', internal_status_key: 'complete' }), 'overdue', TODAY)).toBe(false)
    expect(matchesDate(p({ internal_due_date: '2026-12-17', internal_status_key: 'scheduled' }), 'overdue', TODAY)).toBe(false)
    expect(matchesDate(p({}), 'none', TODAY)).toBe(true)
  })
  it('counts the tiles', () => {
    const t = tileCounts(
      [p({ internal_due_date: '2026-12-10' }), p({ internal_due_date: TODAY }), p({ internal_due_date: '2026-12-20', internal_status_key: 'reviewing' })],
      TODAY
    )
    expect(t).toEqual({ overdue: 1, today: 1, week: 1, reviewing: 1 })
  })
  it('falls back to the client due date', () => {
    expect(matchesDate(p({ client_due_date: TODAY }), 'today', TODAY)).toBe(true)
  })
})

describe('the filter menu', () => {
  const none = { tab: 'all' as const, date: 'any' as const, st: [], cs: [], ow: [] }
  it('narrows by status, client status and owner together', () => {
    const item = p({ internal_assignees: [{ user_id: 's1', name: 'Casey', role: 'ads_manager' }] })
    expect(passes(item, none, TODAY)).toBe(true)
    expect(passes(item, { ...none, st: ['in_progress'], cs: ['in_progress'], ow: ['s1'] }, TODAY)).toBe(true)
    expect(passes(item, { ...none, st: ['to_do'] }, TODAY)).toBe(false)
    expect(passes(item, { ...none, ow: ['s2'] }, TODAY)).toBe(false)
  })
  it('places a Scheduled item by the day it comes back', () => {
    const sched = p({ title: 'S', internal_status_key: 'scheduled', internal_due_date: '2027-01-05' })
    const other = p({ title: 'O', internal_due_date: '2027-01-02' })
    expect([other, sched].sort(byDue).map((x) => x.title)).toEqual(['S', 'O'])
  })
})

describe('grouping and order', () => {
  it('orders client statuses in lifecycle order and sorts rows by due date, no date last', () => {
    const items = [
      p({ id: 'a', client_status_key: 'ongoing', client_status_label: 'Ongoing', internal_due_date: '2026-12-24', title: 'A' }),
      p({ id: 'b', client_status_key: 'scoping', client_status_label: 'Scoping', title: 'B' }),
      p({ id: 'c', client_status_key: 'ongoing', client_status_label: 'Ongoing', internal_due_date: '2026-12-21', title: 'C' }),
      p({ id: 'd', client_status_key: 'ongoing', client_status_label: 'Ongoing', title: 'D' }),
    ]
    const g = groupItems(items, 'cs')
    expect(g.map((x) => x.key)).toEqual(['scoping', 'ongoing'])
    expect(g[1].projects.map((x) => x.id)).toEqual(['c', 'a', 'd'])
  })
  it('groups by internal status in the mockup order, work in progress first', () => {
    const g = groupItems(
      [p({ internal_status_key: 'in_progress' }), p({ internal_status_key: 'scheduled', internal_status_label: 'Scheduled' }), p({ internal_status_key: 'to_do', internal_status_label: 'Queue' })],
      'is'
    )
    expect(g.map((x) => x.key)).toEqual(['in_progress', 'to_do', 'scheduled'])
  })
  it('groups by account alphabetically', () => {
    const g = groupItems([p({ account_id: '2', account_name: 'Zed' }), p({ account_id: '1', account_name: 'Alpha' })], 'acct')
    expect(g.map((x) => x.label)).toEqual(['Alpha', 'Zed'])
  })
  it('byDue is stable on ties by title', () => {
    expect([p({ title: 'b' }), p({ title: 'a' })].sort(byDue).map((x) => x.title)).toEqual(['a', 'b'])
  })
})

describe('labels', () => {
  it('formats due labels', () => {
    expect(dueLabel(TODAY, TODAY)).toBe('Today')
    expect(dueLabel('2026-12-19', TODAY)).toBe('Tomorrow')
    expect(dueLabel('2026-12-24', TODAY)).toBe('Dec 24')
    expect(dueLabel('2027-01-05', TODAY)).toBe('Jan 5')
    expect(dueLabel(null, TODAY)).toBe('')
  })
  it('adds days across a month end', () => {
    expect(addDays('2026-12-30', 3)).toBe('2027-01-02')
  })
  it('flags ready to close', () => {
    expect(readyToClose(p({ internal_status_key: 'complete' }))).toBe(true)
    expect(readyToClose(p({ internal_status_key: 'complete', client_status_done: true }))).toBe(false)
  })
})
