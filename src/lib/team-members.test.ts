import { describe, expect, it } from 'vitest'
import { accessSummary, lastSignInLabel, otherManager, splitAccess, takeovers, toggleAccess, validateInvite, type Member, type TreeAgency } from './team-members'

const tree: TreeAgency[] = [
  { id: 'nw', name: 'Northwind', clients: [
    { id: 'cp', name: 'Cedar', projects: [{ id: 'p1', name: 'Meta' }] },
    { id: 'hl', name: 'Harbor', projects: [{ id: 'p3', name: 'Landing' }] },
  ] },
  { id: 'bm', name: 'Brightside', clients: [{ id: 'rf', name: 'Redwood', projects: [{ id: 'p7', name: 'Retargeting' }, { id: 'p8', name: 'Spring' }] }] },
]
const member = (over: Partial<Member>): Member => ({
  id: 'x', name: 'X', email: 'x@example.com', role: 'ads_manager', active: true,
  granted: [], manages: [], assigned: [], openProjects: 0, lastSignIn: null, me: false, ...over,
})

describe('access', () => {
  it('splits ids by level and ignores unknown ones', () => {
    expect(splitAccess(tree, ['p7', 'nw', 'hl', 'nope'])).toEqual({ agencies: ['nw'], accounts: ['hl'], projects: ['p7'] })
  })
  it('ticking a level drops what is under it, and unticking removes only that', () => {
    expect(toggleAccess(tree, ['p1', 'hl', 'p7'], 'nw')).toEqual(['p7', 'nw'])
    expect(toggleAccess(tree, ['p7', 'p8'], 'rf')).toEqual(['rf'])
    expect(toggleAccess(tree, ['p7', 'nw'], 'nw')).toEqual(['p7'])
  })
  it('summarises, without counting projects twice', () => {
    expect(accessSummary(tree, member({ role: 'admin' }))).toBe('Everything')
    expect(accessSummary(tree, member({ granted: ['hl', 'cp'], assigned: ['p7', 'p3'] }))).toBe('Cedar, Harbor and 1 project')
    expect(accessSummary(tree, member({ granted: ['nw'], assigned: ['p1'] }))).toBe('Northwind')
    expect(accessSummary(tree, member({ assigned: ['p7', 'p8'] }))).toBe('2 projects')
    expect(accessSummary(tree, member({}))).toBeNull()
  })
})

describe('one account manager per agency', () => {
  const riley = member({ id: 'r', name: 'Riley', role: 'account_manager', manages: ['nw'] })
  it('names who loses the agency, only for account managers', () => {
    expect(takeovers(tree, [riley], 'new', 'account_manager', ['nw', 'bm'])).toEqual(['Riley will no longer manage Northwind.'])
    expect(takeovers(tree, [riley], 'new', 'ads_manager', ['nw'])).toEqual([])
    expect(takeovers(tree, [riley], 'r', 'account_manager', ['nw'])).toEqual([])
  })
  it('ignores people who are deactivated', () => {
    expect(otherManager([{ ...riley, active: false }], 'nw', 'new')).toBeNull()
  })
})

describe('inviting', () => {
  it('checks the name and email', () => {
    expect(validateInvite(' ', 'a@b.co')).toBe('Enter a name.')
    expect(validateInvite('A', 'nope')).toBe('Enter a valid email.')
    expect(validateInvite('A', 'A@b.co', ['a@B.co'])).toBe('Someone already uses that email.')
    expect(validateInvite('A', 'a@b.co')).toBeNull()
  })
  it('labels the last sign in in Florida time', () => {
    expect(lastSignInLabel('2026-12-31T02:00:00Z', '2026-12-30')).toBe('Today')
    expect(lastSignInLabel('2026-12-29T15:00:00Z', '2026-12-30')).toBe('Yesterday')
    expect(lastSignInLabel('2026-12-15T15:00:00Z', '2026-12-30')).toBe('Dec 15')
  })
})
