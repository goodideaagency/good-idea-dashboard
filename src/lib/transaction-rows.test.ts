import { describe, expect, it } from 'vitest'
import { accountKey, dayStart, filterRows, invoiceRow, NO_FILTERS, pageOf, readWindow, sessionRow, sortRows, type Lookup, type TxRow } from './transaction-rows'

const look: Lookup = {
  subscription: (id) => (id === 'sub_1' ? { agency: 'Northwind', account: 'Cedar', product: 'Saved name' } : undefined),
  agencyById: (id) => (id === 'ag_1' ? 'Northwind' : undefined),
  agencyByCustomer: (id) => (id === 'cus_1' ? 'Brightside' : undefined),
  serviceByPrice: (id) => (id === 'price_ppc' ? 'White Label PPC' : undefined),
  productName: (id) => (id === 'prod_plan' ? 'Agency Support (10 Credits)' : undefined),
  refunded: (pi) => ({ pi_full: 40000, pi_part: 100 })[pi] ?? 0,
}
const invoice = (over: object = {}, pi = 'pi_ok') => ({
  id: 'in_1',
  created: 1_700_000_000,
  status: 'paid',
  total: 40000,
  currency: 'usd',
  customer: 'cus_1',
  hosted_invoice_url: 'https://invoice.stripe.com/i/x',
  parent: { subscription_details: { subscription: 'sub_1' } },
  lines: { data: [{ pricing: { price_details: { price: 'price_ppc', product: 'prod_x' } } }] },
  payments: { data: [{ payment: { payment_intent: pi } }] },
  ...over,
})

describe('invoiceRow', () => {
  it('names the service, agency and account', () => {
    expect(invoiceRow(invoice(), look)).toMatchObject({ service: 'White Label PPC', agency: 'Northwind', account: 'Cedar', status: 'paid', type: 'Monthly', amount: 40000 })
  })
  it('falls back to the Stripe product and the customer', () => {
    const row = invoiceRow(invoice({ parent: null, lines: { data: [{ pricing: { price_details: { price: 'price_other', product: 'prod_plan' } } }] } }), look)
    expect(row).toMatchObject({ service: 'Agency Support (10 Credits)', agency: 'Brightside', account: '', type: 'One-time' })
  })
  it('marks full and partial refunds, and keeps other statuses', () => {
    expect(invoiceRow(invoice({}, 'pi_full'), look)!.status).toBe('refunded')
    expect(invoiceRow(invoice({}, 'pi_part'), look)!.status).toBe('partial')
    expect(invoiceRow(invoice({ status: 'open' }), look)!.status).toBe('open')
  })
  it('leaves drafts out', () => {
    expect(invoiceRow(invoice({ status: 'draft' }), look)).toBeNull()
  })
})

describe('sessionRow', () => {
  const session = (metadata: object, charge: object = {}) => ({
    id: 'cs_1',
    mode: 'payment',
    payment_status: 'paid',
    amount_total: 10000,
    created: 1_700_000_000,
    metadata,
    payment_intent: { latest_charge: { created: 1_700_000_100, receipt_url: 'https://pay.stripe.com/r', ...charge } },
  })
  it('reads top-ups and dollar projects', () => {
    expect(sessionRow(session({ credit_topup: 'true', agency_id: 'ag_1' }), look)).toMatchObject({ service: 'Credit top-up', type: 'Credits', agency: 'Northwind', account: '' })
    expect(sessionRow(session({ paid_project: 'x', price_id: 'price_ppc', account_name: 'Cedar', agency_name: 'Old name' }), look)).toMatchObject({ service: 'White Label PPC', type: 'One-time', account: 'Cedar', agency: 'Old name' })
    expect(sessionRow(session({ credit_topup: 'true' }, { amount_refunded: 10000 }), look)!.status).toBe('refunded')
  })
  it('ignores other checkouts', () => {
    expect(sessionRow(session({}), look)).toBeNull()
    expect(sessionRow({ ...session({ credit_topup: 'true' }), payment_status: 'unpaid' }, look)).toBeNull()
  })
})

describe('readWindow', () => {
  it('starts each day at New York midnight, summer and winter', () => {
    expect(new Date(dayStart('2026-01-15') * 1000).toISOString()).toBe('2026-01-15T05:00:00.000Z')
    expect(new Date(dayStart('2026-07-15') * 1000).toISOString()).toBe('2026-07-15T04:00:00.000Z')
  })
  it('defaults to the last 30 days, today included', () => {
    expect(readWindow({}, '2026-12-31')).toMatchObject({ range: '30', gte: dayStart('2026-12-02') })
    expect(readWindow({ range: 'nonsense' }, '2026-12-31').range).toBe('30')
    expect(readWindow({ range: 'all' }, '2026-12-31').gte).toBeUndefined()
  })
  it('includes the whole end day of a custom range and ignores bad dates', () => {
    expect(readWindow({ range: 'custom', from: '2026-11-01', to: '2026-11-30' }, '2026-12-31')).toMatchObject({ gte: dayStart('2026-11-01'), lt: dayStart('2026-12-01') })
    expect(readWindow({ range: 'custom', from: 'x' }, '2026-12-31').gte).toBeUndefined()
  })
})

describe('pageOf', () => {
  const list = Array.from({ length: 60 }, (_, i) => i)
  it('cuts the list into pages and stays inside it', () => {
    expect(pageOf(list, 0, 25)).toMatchObject({ at: 0, pages: 3, first: 0 })
    expect(pageOf(list, 2, 25).shown).toEqual(list.slice(50))
    expect(pageOf(list, 9, 25)).toMatchObject({ at: 2, first: 50 })
    expect(pageOf([], 3, 25)).toMatchObject({ at: 0, pages: 1, shown: [] })
  })
})

describe('filterRows and sortRows', () => {
  const row = (id: string, date: number, amount: number, agency: string, account: string): TxRow => ({ id, date, amount, agency, account, service: 'S', type: 'Monthly', currency: 'USD', status: 'paid', url: null })
  const rows = [row('a', 1, 500, 'B', 'Main'), row('b', 2, 100, 'A', ''), row('c', 3, 300, 'A', 'Main')]
  const ids = (r: TxRow[]) => r.map((x) => x.id).join('')
  it('keeps same-named accounts of different agencies apart', () => {
    expect(ids(filterRows(rows, { ...NO_FILTERS, account: accountKey('A', 'Main') }))).toBe('c')
    expect(ids(filterRows(rows, { ...NO_FILTERS, agency: 'A' }))).toBe('bc')
  })
  it('sorts, with blanks last', () => {
    expect(ids(sortRows(rows, 'new'))).toBe('cba')
    expect(ids(sortRows(rows, 'high'))).toBe('acb')
    expect(ids(sortRows(rows, 'account'))).toBe('cab')
  })
})
