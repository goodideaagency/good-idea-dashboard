import { describe, expect, it } from 'vitest'
import { cadenceFor, formFor, serviceBySlug, serviceEntries, templateKey } from './services'

describe('serviceEntries', () => {
  it('lists White Label PPC once, holding every price version', () => {
    const ppc = serviceBySlug('wl-ppc')!
    expect(ppc.label).toBe('White Label PPC')
    expect(ppc.keys.length).toBeGreaterThan(1)
    expect(ppc.keys.every((k) => templateKey(k) === 'wl-ppc')).toBe(true)
    expect(serviceEntries().filter((s) => s.label.startsWith('White Label PPC'))).toHaveLength(1)
  })
  it('puts monthly services first and keeps the paid set up separate', () => {
    const all = serviceEntries()
    const lastMonthly = all.map((s) => s.monthly).lastIndexOf(true)
    expect(all.slice(0, lastMonthly + 1).every((s) => s.monthly)).toBe(true)
    expect(serviceBySlug('ppc-account-setup')).not.toBeNull()
    expect(serviceBySlug('ppc-account-setup-paid')).not.toBeNull()
  })
})

describe('formFor', () => {
  const builtin = { id: 'builtin-a', services: ['a', 'b'] }
  const saved = { id: 'f1', services: ['c'] }
  it('uses the built-in questions until something else is chosen', () => {
    expect(formFor(['a'], [builtin, saved], new Map())).toBe('builtin-a')
    expect(formFor(['z'], [builtin, saved], new Map())).toBeNull()
  })
  it('shows a chosen draft even while agencies still get the old form', () => {
    expect(formFor(['c'], [builtin, saved], new Map([['c', 'old']]))).toBe('f1')
  })
  it('shows nothing for a service set to ask nothing', () => {
    expect(formFor(['a'], [builtin], new Map([['a', null]]))).toBeNull()
  })
})

describe('cadenceFor', () => {
  it('never repeats a one-time checklist and keeps a chosen repeat', () => {
    expect(cadenceFor(false, 'work', 'weekly')).toBe('once')
    expect(cadenceFor(true, 'work', null)).toBe('weekly')
    expect(cadenceFor(true, 'audit', null)).toBe('monthly')
    expect(cadenceFor(true, 'work', 'every_n_days')).toBe('every_n_days')
  })
})
