import { describe, expect, it } from 'vitest'
import { withoutArchived } from './team-scope'

describe('withoutArchived', () => {
  const list = [
    { id: 'a', agency_id: 'ag1', account_id: 'ac1' },
    { id: 'b', agency_id: 'ag1', account_id: 'ac2' },
    { id: 'c', agency_id: 'ag2', account_id: 'ac3' },
    { id: 'd', agency_id: 'ag1', account_id: null },
  ]
  const ids = (agencies: string[], accounts: string[]) =>
    withoutArchived(list, { agencies: new Set(agencies), accounts: new Set(accounts) }).map((x) => x.id).join('')

  it('leaves out work for archived agencies and accounts only', () => {
    expect(ids([], [])).toBe('abcd')
    expect(ids(['ag2'], [])).toBe('abd')
    expect(ids([], ['ac2'])).toBe('acd')
    expect(ids(['ag1'], ['ac3'])).toBe('')
  })
})
