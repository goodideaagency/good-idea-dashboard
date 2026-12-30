import { describe, expect, it } from 'vitest'
import { openableScope } from './team-scope'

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
