import { describe, it, expect } from 'vitest'
import {
  filterProjects,
  sortProjects,
  groupProjects,
  nextDue,
  isOverdue,
  formatDueDate,
  todayInBusinessTime,
  parseGroupBy,
  parseSortBy,
  pillClass,
  serviceLabel,
  type TeamProject,
} from './team-projects'

let n = 0
function project(over: Partial<TeamProject> = {}): TeamProject {
  n += 1
  return {
    id: `p${n}`,
    agency_id: 'ag1',
    agency_name: 'Agency One',
    account_id: 'ac1',
    account_name: 'Client One',
    title: `Project ${n}`,
    service_key: null,
    client_status_id: 's-todo',
    client_status_key: 'to_do',
    client_status_label: 'To Do',
    client_status_color: 'gray',
    client_status_sort: 20,
    client_status_done: false,
    client_due_date: null,
    client_assignee: null,
    client_assignee_name: null,
    comments_as_assignee: false,
    credit_cost: null,
    internal_sync_status: false,
    requested_by_name: null,
    internal_status_id: 'i-todo',
    internal_status_key: 'to_do',
    internal_status_label: 'To Do',
    internal_status_color: 'gray',
    internal_due_date: null,
    internal_assignees: [],
    created_at: '2026-12-01T00:00:00Z',
    updated_at: '2026-12-01T00:00:00Z',
    closed_at: null,
    ...over,
  }
}

const inProgress = {
  client_status_key: 'in_progress',
  client_status_label: 'In Progress',
  client_status_color: 'blue',
  client_status_sort: 30,
}
const complete = {
  client_status_key: 'complete',
  client_status_label: 'Complete',
  client_status_color: 'green',
  client_status_sort: 60,
  client_status_done: true,
}

describe('filterProjects', () => {
  const a = project({ title: 'Audit', agency_id: 'ag1', client_assignee: 'u1' })
  const b = project({ title: 'Launch', agency_id: 'ag2', agency_name: 'Agency Two', ...inProgress })
  const c = project({
    title: 'Report',
    internal_assignees: [{ user_id: 'u2', name: 'Two', role: 'ads_manager' }],
    ...complete,
  })
  const all = [a, b, c]

  it('returns everything with no filters', () => {
    expect(filterProjects(all, {})).toHaveLength(3)
  })
  it('filters by agency', () => {
    expect(filterProjects(all, { agency: 'ag2' }).map((p) => p.title)).toEqual(['Launch'])
  })
  it('filters by client status key', () => {
    expect(filterProjects(all, { status: 'in_progress' }).map((p) => p.title)).toEqual(['Launch'])
  })
  it('can hide finished projects', () => {
    expect(filterProjects(all, { hideDone: true }).map((p) => p.title)).toEqual(['Audit', 'Launch'])
  })
  it('"me" matches either the client-facing or an internal assignment', () => {
    expect(filterProjects(all, { assignee: 'me' }, 'u1').map((p) => p.title)).toEqual(['Audit'])
    expect(filterProjects(all, { assignee: 'me' }, 'u2').map((p) => p.title)).toEqual(['Report'])
  })
  it('"me" with no known user matches nothing', () => {
    expect(filterProjects(all, { assignee: 'me' })).toEqual([])
  })
  it('a specific person works the same way', () => {
    expect(filterProjects(all, { assignee: 'u2' }).map((p) => p.title)).toEqual(['Report'])
  })
  it('"none" finds projects nobody is on', () => {
    expect(filterProjects(all, { assignee: 'none' }).map((p) => p.title)).toEqual(['Launch'])
  })
  it('search looks at title, client and agency, ignoring case and spaces at the ends', () => {
    expect(filterProjects(all, { q: '  AUDIT ' }).map((p) => p.title)).toEqual(['Audit'])
    expect(filterProjects(all, { q: 'agency two' }).map((p) => p.title)).toEqual(['Launch'])
    expect(filterProjects(all, { q: 'client one' })).toHaveLength(3)
    expect(filterProjects(all, { q: 'zzz' })).toEqual([])
  })
  it('filters combine', () => {
    expect(filterProjects(all, { agency: 'ag1', hideDone: true }).map((p) => p.title)).toEqual(['Audit'])
  })
})

describe('sortProjects', () => {
  it('sorts by the soonest of the two due dates, projects with no date last, then by title', () => {
    const p1 = project({ title: 'B no date' })
    const p2 = project({ title: 'A no date' })
    const p3 = project({ title: 'Later', client_due_date: '2026-12-30' })
    const p4 = project({ title: 'Sooner via internal', client_due_date: '2026-12-31', internal_due_date: '2026-12-20' })
    const sorted = sortProjects([p1, p2, p3, p4], 'due').map((p) => p.title)
    expect(sorted).toEqual(['Sooner via internal', 'Later', 'A no date', 'B no date'])
  })
  it('sorts by most recently updated first', () => {
    const p1 = project({ title: 'Old', updated_at: '2026-12-01T00:00:00Z' })
    const p2 = project({ title: 'New', updated_at: '2026-12-10T00:00:00Z' })
    expect(sortProjects([p1, p2], 'updated').map((p) => p.title)).toEqual(['New', 'Old'])
  })
  it('sorts by title, ignoring case', () => {
    const list = [project({ title: 'banana' }), project({ title: 'Apple' })]
    expect(sortProjects(list, 'title').map((p) => p.title)).toEqual(['Apple', 'banana'])
  })
  it('does not change the list it was given', () => {
    const list = [project({ title: 'b' }), project({ title: 'a' })]
    const before = list.map((p) => p.title)
    sortProjects(list, 'title')
    expect(list.map((p) => p.title)).toEqual(before)
  })
})

describe('nextDue', () => {
  it('is the earlier of the two, or null with none', () => {
    expect(nextDue(project({ client_due_date: '2026-12-31', internal_due_date: '2026-12-20' }))).toBe('2026-12-20')
    expect(nextDue(project({ internal_due_date: '2026-12-20' }))).toBe('2026-12-20')
    expect(nextDue(project())).toBeNull()
  })
})

describe('groupProjects', () => {
  const todo = project({ title: 'T' })
  const prog = project({ title: 'P', ...inProgress })
  const done = project({ title: 'D', ...complete })
  const other = project({ title: 'O', agency_id: 'ag2', agency_name: 'Zed Agency' })

  it('groups by status in status order, and drops empty groups', () => {
    const groups = groupProjects([done, prog, todo], 'status')
    expect(groups.map((g) => g.label)).toEqual(['To Do', 'In Progress', 'Complete'])
    expect(groups.map((g) => g.projects.length)).toEqual([1, 1, 1])
    expect(groups[1].color).toBe('blue')
  })
  it('keeps the incoming order inside each group', () => {
    const t1 = project({ title: 'first' })
    const t2 = project({ title: 'second' })
    expect(groupProjects([t1, t2], 'status')[0].projects.map((p) => p.title)).toEqual(['first', 'second'])
  })
  it('groups by agency, alphabetically', () => {
    const groups = groupProjects([other, todo], 'agency')
    expect(groups.map((g) => g.label)).toEqual(['Agency One', 'Zed Agency'])
    expect(groups[0].color).toBeNull()
  })
  it('can skip grouping, and returns nothing for an empty list', () => {
    expect(groupProjects([todo, prog], 'none')).toHaveLength(1)
    expect(groupProjects([], 'none')).toEqual([])
    expect(groupProjects([], 'status')).toEqual([])
  })
})

describe('due dates', () => {
  it('knows what is overdue (only dates before today)', () => {
    expect(isOverdue('2026-12-17', '2026-12-18')).toBe(true)
    expect(isOverdue('2026-12-18', '2026-12-18')).toBe(false)
    expect(isOverdue('2026-12-19', '2026-12-18')).toBe(false)
    expect(isOverdue(null, '2026-12-18')).toBe(false)
  })
  it('formats short, adding the year only when it is not this year', () => {
    expect(formatDueDate('2026-12-18', '2026-06-01')).toBe('Dec 18')
    expect(formatDueDate('2027-01-05', '2026-12-18')).toBe('Jan 5, 2027')
    expect(formatDueDate(null, '2026-12-18')).toBe('')
    expect(formatDueDate('garbage', '2026-12-18')).toBe('garbage')
  })
  it('today is read in Florida time, not the server clock', () => {
    // 3 a.m. UTC on Dec 19 is still the evening of Dec 18 in New York.
    expect(todayInBusinessTime(new Date('2026-12-19T03:00:00Z'))).toBe('2026-12-18')
    expect(todayInBusinessTime(new Date('2026-12-19T15:00:00Z'))).toBe('2026-12-19')
  })
})

describe('small helpers', () => {
  it('reads the group and sort options from the address, falling back to defaults', () => {
    expect(parseGroupBy('agency')).toBe('agency')
    expect(parseGroupBy('none')).toBe('none')
    expect(parseGroupBy('nonsense')).toBe('status')
    expect(parseGroupBy(undefined)).toBe('status')
    expect(parseSortBy('updated')).toBe('updated')
    expect(parseSortBy('title')).toBe('title')
    expect(parseSortBy('x')).toBe('due')
  })
  it('maps status colours to classes, with gray as the fallback', () => {
    expect(pillClass('green')).toContain('green')
    expect(pillClass('mystery')).toBe(pillClass('gray'))
    expect(pillClass(null)).toBe(pillClass('gray'))
  })
  it('makes service keys readable', () => {
    expect(serviceLabel('white_label_ppc')).toBe('White label ppc')
    expect(serviceLabel(null)).toBe('')
    expect(serviceLabel('ppc-account-setup-paid')).toBe('PPC Account Set Up')
  })
})
