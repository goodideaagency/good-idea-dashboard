import { describe, expect, it } from 'vitest'
import { activePlans, openableScope } from './team-scope'

const project = { agency_id: 'g2', agency_name: 'Beta', account_id: 'c2', account_name: 'Bistro' }

describe('openableScope', () => {
  it('adds the agency and account of a project someone is only assigned to', () => {
    const r = openableScope([], [], [project, project])
    expect(r.agencies).toEqual([{ id: 'g2', name: 'Beta', archived: false }])
    expect(r.accounts).toEqual([{ id: 'c2', agency_id: 'g2', name: 'Bistro', archived: false }])
  })

  it('keeps what access already gives, without duplicates, sorted by name', () => {
    const r = openableScope(
      [{ id: 'g2', name: 'Beta', archived: true }, { id: 'g1', name: 'Alpha', archived: false }],
      [],
      [project],
    )
    expect(r.agencies.map((a) => [a.name, a.archived])).toEqual([['Alpha', false], ['Beta', true]])
  })
})

describe('activePlans', () => {
  const p = (id: string, account: string, status: string, done = false) => ({ id, account_id: account, title: `Plan ${id}`, client_status_key: status, client_status_done: done })

  it('counts ongoing and repeating work that is not finished, not one-off work', () => {
    const plans = activePlans(
      [p('1', 'a', 'ongoing'), p('2', 'b', 'scoping'), p('3', 'c', 'in_progress'), p('4', 'd', 'complete', true)],
      new Set(['2', '4']),
      [],
    )
    expect([...plans.keys()]).toEqual(['a', 'b'])
  })

  it('counts a live subscription, naming it only when there is no project for it', () => {
    const plans = activePlans(
      [p('1', 'a', 'ongoing')],
      new Set(),
      [{ account_id: 'a', product_name: 'PPC' }, { account_id: 'b', product_name: null }],
    )
    expect(plans.get('a')).toEqual(['Plan 1'])
    expect(plans.get('b')).toEqual(['Subscription'])
  })
})
