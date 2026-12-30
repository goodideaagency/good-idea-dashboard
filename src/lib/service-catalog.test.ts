import { describe, it, expect } from 'vitest'
import {
  ONE_TIME_SERVICES,
  MANAGED_SERVICES,
  getServiceByKey,
  getManagedServiceByPriceId,
  PAID_PROJECTS,
  getPaidProjectByKey,
  buildInternalTaskName,
} from './service-catalog'

// The catalog is hand-edited code with ClickUp ids and Stripe price ids pasted
// in. These checks catch the typos that otherwise only show up as a silent
// failure in front of a paying customer (see the note above MANAGED_SERVICES).

describe('one-time services', () => {
  it('has a unique key for every service', () => {
    const keys = ONE_TIME_SERVICES.map((s) => s.key)
    expect(new Set(keys).size).toBe(keys.length)
  })

  it('has a positive whole-number credit cost for every service', () => {
    for (const s of ONE_TIME_SERVICES) {
      expect(Number.isInteger(s.baseCreditCost), `${s.key} cost`).toBe(true)
      expect(s.baseCreditCost, `${s.key} cost`).toBeGreaterThan(0)
    }
  })

  it('has a label and an internal list for every service', () => {
    for (const s of ONE_TIME_SERVICES) {
      expect(s.label.trim(), `${s.key} label`).not.toBe('')
      expect(s.internalListId.trim(), `${s.key} list`).not.toBe('')
    }
  })

  it('finds a service by key, and returns nothing for an unknown key', () => {
    const first = ONE_TIME_SERVICES[0]
    expect(getServiceByKey(first.key)).toBe(first)
    expect(getServiceByKey('not-a-real-service')).toBeUndefined()
  })
})

describe('managed (subscription) services', () => {
  it('has a unique Stripe price id and key for every service', () => {
    const prices = MANAGED_SERVICES.map((s) => s.priceId)
    const keys = MANAGED_SERVICES.map((s) => s.key)
    expect(new Set(prices).size).toBe(prices.length)
    expect(new Set(keys).size).toBe(keys.length)
  })

  it('uses real-looking Stripe price ids', () => {
    for (const s of MANAGED_SERVICES) {
      expect(s.priceId, s.key).toMatch(/^price_[A-Za-z0-9]+$/)
    }
  })

  it('finds a service by price id, and returns nothing for an unknown price', () => {
    const first = MANAGED_SERVICES[0]
    expect(getManagedServiceByPriceId(first.priceId)).toBe(first)
    expect(getManagedServiceByPriceId('price_unknown')).toBeUndefined()
  })
})

describe('dollar one-off projects', () => {
  it('has a unique key and price id, separate from the other catalogs', () => {
    const keys = [...ONE_TIME_SERVICES, ...MANAGED_SERVICES, ...PAID_PROJECTS].map((s) => s.key)
    expect(new Set(keys).size).toBe(keys.length)
    const prices = [...MANAGED_SERVICES, ...PAID_PROJECTS].map((s) => s.priceId)
    expect(new Set(prices).size).toBe(prices.length)
  })

  it('has a real-looking price id and both ClickUp lists', () => {
    for (const p of PAID_PROJECTS) {
      expect(p.priceId, p.key).toMatch(/^price_[A-Za-z0-9]+$/)
      expect(p.internalListId.trim(), p.key).not.toBe('')
      expect(p.formListId.trim(), p.key).not.toBe('')
      expect(p.fieldIds.length, p.key).toBeGreaterThan(0)
    }
  })

  it('finds a project by key', () => {
    expect(getPaidProjectByKey(PAID_PROJECTS[0].key)).toBe(PAID_PROJECTS[0])
    expect(getPaidProjectByKey('not-a-real-project')).toBeUndefined()
  })
})

describe('intake form field lists', () => {
  const all = [...ONE_TIME_SERVICES, ...MANAGED_SERVICES, ...PAID_PROJECTS]

  it('lists each field at most once per service', () => {
    for (const s of all) {
      expect(new Set(s.fieldIds).size, `${s.key} duplicate field ids`).toBe(s.fieldIds.length)
    }
  })

  it('only puts a field in a section if it is also in the service allow-list', () => {
    for (const s of all) {
      const allowed = new Set(s.fieldIds)
      for (const section of s.sections ?? []) {
        for (const id of section.fieldIds) {
          expect(allowed.has(id), `${s.key} → "${section.title}" uses ${id} which is not in fieldIds`).toBe(true)
        }
      }
    }
  })

  it('never shows the same field in two sections of one form', () => {
    for (const s of all) {
      const seen = new Set<string>()
      for (const section of s.sections ?? []) {
        for (const id of section.fieldIds) {
          expect(seen.has(id), `${s.key}: ${id} appears in more than one section`).toBe(false)
          seen.add(id)
        }
      }
    }
  })
})

describe('buildInternalTaskName', () => {
  it('builds the INTERNAL-prefixed name the team searches for', () => {
    expect(buildInternalTaskName('PPC Account Audit', 'Acme Agency', 'Joe Plumbing')).toBe(
      'INTERNAL: PPC Account Audit - Acme Agency - Joe Plumbing'
    )
  })
})
