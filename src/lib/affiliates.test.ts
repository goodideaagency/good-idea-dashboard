import { describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/stripe', () => ({ stripe: {} }))
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: () => ({}) }))
vi.mock('@/lib/subscriptions', () => ({ getCreditsPriceIds: async () => new Set() }))

import { buildStatement, introRateCopy, normalizeCode, statementToCsv, type Affiliate, type CommissionData, type FeeLine } from './affiliates'
import { readAffiliateForm } from './affiliate-form'

const partner: Affiliate = {
  id: 'p', name: 'Partner', code: 'PART1', contact_email: null, commission_type: 'percent', commission_value: 10,
  commission_months: null, intro_discount_cents: 5000, intro_discount_months: 3, active: true, notes: null, created_at: '',
}
const fee = (over: Partial<FeeLine>): FeeLine => ({
  id: 'in_1', agencyId: 'a', paidAt: new Date('2026-11-10T12:00:00Z'), netCents: 35000, subscriptionId: 'sub_1',
  kind: 'invoice', disputed: false, ...over,
})
const data = (fees: FeeLine[], status = 'active', affiliate = partner): CommissionData => ({
  affiliate,
  incomplete: false,
  fees,
  agencies: [{
    id: 'a', name: '=Acme', referredAt: new Date('2026-11-01T12:00:00Z'), source: 'code', customerIds: ['cus'], creditPriceIds: new Set(),
    subs: [{ stripe_subscription_id: 'sub_1', stripe_customer_id: 'cus', stripe_price_id: 'price', product_name: 'PPC', status, created_at: '2026-11-02T00:00:00Z', account_name: 'Client' }],
  }],
})

describe('affiliate commission', () => {
  it('pays the percentage of what was collected that month only', () => {
    const st = buildStatement(data([fee({}), fee({ id: 'in_2', paidAt: new Date('2026-12-10T12:00:00Z') })]), '2026-11', [])
    expect(st.feesCents).toBe(35000)
    expect(st.totalCents).toBe(3500)
  })

  it('pays nothing on credit top-ups once no managed account is active', () => {
    const st = buildStatement(data([fee({ kind: 'topup', subscriptionId: null })], 'canceled'), '2026-11', [])
    expect(st.totalCents).toBe(0)
  })

  it('takes a later refund out of the next statement', () => {
    const paid = {
      period: '2026-11', commission_cents: 3500, adjustments_cents: 0, total_cents: 3500, lines: [], adjustments: [],
      payment_reference: null, paid_at: '2026-12-15T00:00:00Z', paid_by: null,
    }
    const st = buildStatement(data([fee({ netCents: 0 })]), '2026-12', [paid])
    expect(st.adjustments).toEqual([{ period: '2026-11', cents: -3500 }])
    expect(st.totalCents).toBe(-3500)
  })

  it('does not let an agency name run as a spreadsheet formula', () => {
    const d = data([fee({})])
    expect(statementToCsv(partner, buildStatement(d, '2026-11', []))).toContain("'=Acme")
  })

  it('reads codes and the introductory rate', () => {
    expect(normalizeCode(' part1 ')).toBe('PART1')
    expect(introRateCopy(partner, 40000)).toBe('$350.00/mo for your first 3 months')
  })
})

describe('add affiliate form', () => {
  const form = (over: Record<string, string> = {}) => {
    const f = new FormData()
    Object.entries({ name: 'Partner', code: 'part1', commission_type: 'percent', commission_value: '10', ...over }).forEach(([k, v]) => f.set(k, v))
    return f
  }

  it('saves a percentage partner with no discount', () => {
    const read = readAffiliateForm(form())
    expect(read.ok && read.row).toMatchObject({ code: 'PART1', commission_value: 10, commission_months: null, intro_discount_cents: 0 })
  })

  it('refuses amounts that do not make sense', () => {
    expect(readAffiliateForm(form({ commission_value: '' })).ok).toBe(false)
    expect(readAffiliateForm(form({ commission_value: '150' })).ok).toBe(false)
    expect(readAffiliateForm(form({ discount_type: 'amount', discount_value: '50' })).ok).toBe(false)
  })
})

describe('percentage discounts', () => {
  const form = (extra: Record<string, string>) => {
    const f = new FormData()
    for (const [k, v] of Object.entries({ name: 'P', code: 'PART1', commission_type: 'percent', commission_value: '10', intro_discount_months: '3', ...extra })) f.set(k, v)
    return f
  }

  it('saves a percentage or an amount, never both', () => {
    const pct = readAffiliateForm(form({ discount_type: 'percent', discount_value: '20' }))
    expect(pct.ok && pct.row).toMatchObject({ intro_discount_percent: 20, intro_discount_cents: 0, intro_discount_months: 3 })
    const amt = readAffiliateForm(form({ discount_type: 'amount', discount_value: '50' }))
    expect(amt.ok && amt.row).toMatchObject({ intro_discount_percent: 0, intro_discount_cents: 5000 })
    expect(readAffiliateForm(form({ discount_type: 'percent', discount_value: '120' })).ok).toBe(false)
    expect(readAffiliateForm(form({ discount_type: 'percent', discount_value: '' })).ok).toBe(false)
  })
})

