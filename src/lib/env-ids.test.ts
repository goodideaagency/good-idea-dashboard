import { describe, it, expect, afterEach, vi } from 'vitest'
import { makeEnvId } from './env-ids'

// These tests guard two promises:
//  1. In production (no override set) every id is returned exactly as written,
//     so adding the translation layer cannot change production behavior.
//  2. In staging a map really swaps every kind of id: ClickUp lists, custom
//     fields, templates, and Stripe prices, and the old production id stops
//     matching, so staging can never quietly act on production data.

describe('makeEnvId', () => {
  it('returns ids unchanged when nothing is set', () => {
    expect(makeEnvId(undefined)('901418378713')).toBe('901418378713')
    expect(makeEnvId('')('901418378713')).toBe('901418378713')
    expect(makeEnvId('   ')('abc')).toBe('abc')
  })

  it('swaps mapped ids and passes unmapped ones through', () => {
    const t = makeEnvId('{"111":"222"}')
    expect(t('111')).toBe('222')
    expect(t('999')).toBe('999')
  })

  it('refuses a map that is not valid JSON', () => {
    expect(() => makeEnvId('{nope')).toThrow(/not valid JSON/)
  })

  it('refuses a map that is not an object', () => {
    expect(() => makeEnvId('["a","b"]')).toThrow(/JSON object/)
    expect(() => makeEnvId('"text"')).toThrow(/JSON object/)
    expect(() => makeEnvId('null')).toThrow(/JSON object/)
  })

  it('refuses empty or non-text targets, which would silently break an id', () => {
    expect(() => makeEnvId('{"111":""}')).toThrow(/empty or non-text/)
    expect(() => makeEnvId('{"111":5}')).toThrow(/empty or non-text/)
  })
})

describe('the real catalog in production (no overrides)', () => {
  it('keeps every production id exactly as written', async () => {
    vi.resetModules()
    delete process.env.ENV_ID_OVERRIDES
    const c = await import('./service-catalog')
    expect(c.CREDIT_COST_FIELD_ID).toBe('d3a43790-4712-4aba-bd9c-40bcfeb3952f')
    expect(c.AGENCY_FIELD_ID).toBe('27810910-acdc-42b0-a3ac-95b85828976c')
    const audit = c.getServiceByKey('ppc-account-audit')!
    expect(audit.internalListId).toBe('901418382325')
    expect(audit.templateId).toBe('t-86bb24h91')
    expect(c.getManagedServiceByPriceId('price_1RiIbAFMJ3Zn4Zd2G6YYzB0C')?.key).toBe('wl-ppc')
    expect(c.getManagedServiceByPriceId('price_1S7xx2FMJ3Zn4Zd2lrdjo9SK')?.key).toBe('wl-meta-ads')
    expect(c.getManagedServiceByPriceId('price_1RiIbAFMJ3Zn4Zd2G6YYzB0C')?.internalListId).toBe('901418378713')
  })

  it('does not add keys to services that never had them', async () => {
    vi.resetModules()
    delete process.env.ENV_ID_OVERRIDES
    const c = await import('./service-catalog')
    const simple = c.getServiceByKey('consulting-30')!
    expect(simple.templateId).toBeUndefined()
    expect(simple.fieldIds).toEqual([])
    // The real guard: no service anywhere carries an own key whose value is
    // undefined. (An earlier version added empty templateId/sections/
    // optionalFieldIds keys to every service; toBeUndefined() above cannot see
    // that, because a missing key and an empty key both read as undefined.)
    for (const s of [...c.ONE_TIME_SERVICES, ...c.MANAGED_SERVICES]) {
      for (const [key, value] of Object.entries(s)) {
        expect(value, `${s.key}.${key}`).not.toBeUndefined()
      }
    }
  })
})

describe('the real catalog in staging (with overrides)', () => {
  afterEach(() => {
    delete process.env.ENV_ID_OVERRIDES
    vi.resetModules()
  })

  async function loadWith(map: Record<string, string>) {
    vi.resetModules()
    process.env.ENV_ID_OVERRIDES = JSON.stringify(map)
    return import('./service-catalog')
  }

  it('swaps list, template and field ids for a one-time service', async () => {
    const c = await loadWith({
      '901418382325': 'STG-LIST',
      't-86bb24h91': 'STG-TEMPLATE',
      '0da31b43-7299-4c84-8218-ff618751525f': 'STG-FIELD', // Google Ads Account to Audit
      'd3a43790-4712-4aba-bd9c-40bcfeb3952f': 'STG-COST',
    })
    const audit = c.getServiceByKey('ppc-account-audit')!
    expect(audit.internalListId).toBe('STG-LIST')
    expect(audit.templateId).toBe('STG-TEMPLATE')
    expect(audit.fieldIds).toContain('STG-FIELD')
    expect(audit.fieldIds).not.toContain('0da31b43-7299-4c84-8218-ff618751525f')
    expect(audit.sections!.flatMap((s) => s.fieldIds)).toContain('STG-FIELD')
    expect(c.CREDIT_COST_FIELD_ID).toBe('STG-COST')
  })

  it('finds a managed service by its staging price, and ignores the production price', async () => {
    const c = await loadWith({
      price_1RiIbAFMJ3Zn4Zd2G6YYzB0C: 'price_STAGING_PPC',
      '901418378713': 'STG-PPC-LIST',
    })
    const svc = c.getManagedServiceByPriceId('price_STAGING_PPC')
    expect(svc?.key).toBe('wl-ppc')
    expect(svc?.internalListId).toBe('STG-PPC-LIST')
    // The production price must NOT resolve in staging.
    expect(c.getManagedServiceByPriceId('price_1RiIbAFMJ3Zn4Zd2G6YYzB0C')).toBeUndefined()
  })

  it('leaves ids that have no mapping untouched', async () => {
    const c = await loadWith({ '901418382325': 'STG-LIST' })
    expect(c.getServiceByKey('basic-tracking-setup')!.internalListId).toBe('901419012375')
  })
})
