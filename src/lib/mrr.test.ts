import { describe, it, expect } from 'vitest'
import { calculateMrrCents, formatMoney } from './mrr'

const sub = (status: string | null, amount_cents: number | null, interval: string | null) => ({
  status,
  amount_cents,
  interval,
})

describe('calculateMrrCents', () => {
  it('counts monthly subscriptions at face value', () => {
    expect(calculateMrrCents([sub('active', 29900, 'month')])).toBe(29900)
  })

  it('spreads yearly subscriptions across 12 months', () => {
    expect(calculateMrrCents([sub('active', 120000, 'year')])).toBe(10000)
  })

  it('converts weekly and daily subscriptions to a monthly equivalent', () => {
    expect(calculateMrrCents([sub('active', 1200, 'week')])).toBeCloseTo((1200 * 52) / 12)
    expect(calculateMrrCents([sub('active', 100, 'day')])).toBeCloseTo((100 * 365) / 12)
  })

  it('counts trialing subscriptions as active', () => {
    expect(calculateMrrCents([sub('trialing', 5000, 'month')])).toBe(5000)
  })

  it('ignores canceled, past_due, unpaid and unknown-status subscriptions', () => {
    const subs = [
      sub('canceled', 10000, 'month'),
      sub('past_due', 10000, 'month'),
      sub('unpaid', 10000, 'month'),
      sub(null, 10000, 'month'),
    ]
    expect(calculateMrrCents(subs)).toBe(0)
  })

  it('treats a missing amount as zero (e.g. demo-data subscriptions)', () => {
    expect(calculateMrrCents([sub('active', null, 'month')])).toBe(0)
  })

  it('treats a missing interval as monthly', () => {
    expect(calculateMrrCents([sub('active', 7000, null)])).toBe(7000)
  })

  it('adds up a mixed set', () => {
    const subs = [sub('active', 29900, 'month'), sub('active', 120000, 'year'), sub('canceled', 99999, 'month')]
    expect(calculateMrrCents(subs)).toBe(39900)
  })

  it('returns 0 for an empty list', () => {
    expect(calculateMrrCents([])).toBe(0)
  })
})

describe('formatMoney', () => {
  it('formats cents as whole US dollars', () => {
    expect(formatMoney(29900)).toBe('$299')
    expect(formatMoney(0)).toBe('$0')
  })
})
