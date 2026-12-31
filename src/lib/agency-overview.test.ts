import { describe, expect, it } from 'vitest'
import { summarizeAgencies } from './agency-overview'

const agencies = [
  { id: 'a', name: 'Alpha', archived: false },
  { id: 'b', name: 'Gone', archived: true },
  { id: 'c', name: 'Ours', archived: false },
]
const sub = (agency_id: string, status: string, cancel = false) => ({
  agency_id, status, amount_cents: 1000, interval: 'month', cancel_at_period_end: cancel,
})

describe('summarizeAgencies', () => {
  it('counts only agencies that are shown', () => {
    const out = summarizeAgencies(agencies, [sub('a', 'active'), sub('b', 'active'), sub('c', 'active')], new Set(['c']))
    expect(out.rows.map((r) => r.id)).toEqual(['a'])
    expect(out.totals).toEqual({ activeSubscriptions: 1, agencies: 1, pendingCancellation: 0, mrrCents: 1000 })
  })

  it('counts live subscriptions that are set to cancel', () => {
    const out = summarizeAgencies(agencies, [sub('a', 'active', true), sub('a', 'canceled', true), sub('a', 'trialing')], new Set())
    expect(out.totals.activeSubscriptions).toBe(2)
    expect(out.totals.pendingCancellation).toBe(1)
  })
})
