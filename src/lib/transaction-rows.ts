// The team Transactions page: turning Stripe records into rows, and filtering and sorting them.
// Pure (no Stripe or database imports), so the browser and the tests can use it.

export type TxStatus = 'paid' | 'open' | 'refunded' | 'partial' | 'void' | 'uncollectible'
export type TxType = 'Monthly' | 'One-time' | 'Credits'
export type TxRow = {
  id: string
  date: number // epoch ms
  service: string
  type: TxType
  agency: string
  account: string // '' when the payment belongs to no account
  amount: number // cents
  currency: string
  status: TxStatus
  url: string | null // Stripe invoice or receipt page
}

export const STATUS_LABEL: Record<TxStatus, [color: string, label: string]> = {
  paid: ['green', 'Paid'],
  open: ['amber', 'Open'],
  refunded: ['gray', 'Refunded'],
  partial: ['gray', 'Part refunded'],
  void: ['gray', 'Void'],
  uncollectible: ['red', 'Uncollectible'],
}

export const BUSINESS_ZONE = 'America/New_York'

// ---- date range ---------------------------------------------------------------------------------

export type Range = '30' | '90' | '365' | 'all' | 'custom'
export const RANGES: [Range, string][] = [
  ['30', 'Last 30 days'],
  ['90', 'Last 90 days'],
  ['365', 'Last 12 months'],
  ['all', 'All time'],
  ['custom', 'Custom'],
]
export type Window = { range: Range; from: string; to: string; gte?: number; lt?: number } // gte/lt in seconds

const isDay = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v))
const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T12:00:00Z`) + n * 86400000).toISOString().slice(0, 10)

// Seconds since 1970 at which this day starts for the business (New York).
export function dayStart(day: string): number {
  const utc = Date.parse(`${day}T00:00:00Z`)
  // At midnight UTC, New York reads 19:00 or 20:00 the evening before.
  const hour = Number(new Intl.DateTimeFormat('en-US', { timeZone: BUSINESS_ZONE, hour: '2-digit', hourCycle: 'h23' }).format(utc))
  return utc / 1000 + (24 - hour) * 3600
}

export function readWindow(params: { range?: string; from?: string; to?: string }, today: string): Window {
  const range = RANGES.some(([r]) => r === params.range) ? (params.range as Range) : '30'
  if (range === 'all') return { range, from: '', to: '' }
  if (range === 'custom') {
    const from = isDay(params.from) ? params.from : ''
    const to = isDay(params.to) ? params.to : ''
    return { range, from, to, gte: from ? dayStart(from) : undefined, lt: to ? dayStart(addDays(to, 1)) : undefined }
  }
  return { range, from: '', to: '', gte: dayStart(addDays(today, 1 - Number(range))) }
}

// ---- Stripe records to rows ---------------------------------------------------------------------

export type Lookup = {
  subscription: (id: string) => { agency?: string; account?: string; product?: string } | undefined
  agencyById: (id: string) => string | undefined
  agencyByCustomer: (id: string) => string | undefined
  serviceByPrice: (id: string) => string | undefined
  productName: (id: string) => string | undefined
  refunded: (paymentIntent: string) => number // cents returned
}

/* eslint-disable @typescript-eslint/no-explicit-any */
const idOf = (v: any): string => (typeof v === 'string' ? v : (v?.id ?? ''))

function refundStatus(returned: number, amount: number): TxStatus {
  if (returned <= 0) return 'paid'
  return returned >= amount ? 'refunded' : 'partial'
}

export function invoiceRow(inv: any, look: Lookup): TxRow | null {
  // A draft is not a charge yet and has nothing to view.
  if (inv.status === 'draft') return null
  const subId = idOf(inv.parent?.subscription_details?.subscription ?? inv.subscription)
  const sub = subId ? look.subscription(subId) : undefined
  const line = inv.lines?.data?.[0]
  const price = idOf(line?.pricing?.price_details?.price ?? line?.price)
  const product = idOf(line?.pricing?.price_details?.product ?? line?.price?.product)
  const amount: number = inv.total ?? inv.amount_paid ?? 0
  let status: TxStatus = inv.status === 'open' || inv.status === 'void' || inv.status === 'uncollectible' ? inv.status : 'paid'
  if (status === 'paid') {
    const returned = (inv.payments?.data ?? []).reduce((n: number, p: any) => n + look.refunded(idOf(p.payment?.payment_intent)), 0)
    status = refundStatus(returned, amount)
  }
  return {
    id: inv.id,
    date: inv.created * 1000,
    service: (price && look.serviceByPrice(price)) || (product && look.productName(product)) || sub?.product || line?.description || 'Invoice',
    type: subId ? 'Monthly' : 'One-time',
    agency: sub?.agency ?? look.agencyByCustomer(idOf(inv.customer)) ?? inv.metadata?.agency_name ?? inv.customer_name ?? '',
    account: sub?.account ?? '',
    amount,
    currency: (inv.currency ?? 'usd').toUpperCase(),
    status,
    url: inv.hosted_invoice_url ?? null,
  }
}

// Credit top-ups and dollar projects are one-time checkouts, which Stripe does not invoice.
export function sessionRow(sess: any, look: Lookup): TxRow | null {
  const topup = sess.metadata?.credit_topup === 'true'
  if (sess.mode !== 'payment' || sess.payment_status !== 'paid' || sess.invoice) return null
  if (!topup && !sess.metadata?.paid_project) return null
  const intent = typeof sess.payment_intent === 'object' ? sess.payment_intent : null
  const charge = typeof intent?.latest_charge === 'object' ? intent.latest_charge : null
  const line = sess.line_items?.data?.[0]
  const price = sess.metadata?.price_id ?? idOf(line?.price)
  const amount: number = sess.amount_total ?? 0
  return {
    id: sess.id,
    date: (charge?.created ?? sess.created) * 1000,
    service: topup ? 'Credit top-up' : (price && look.serviceByPrice(price)) || line?.description || 'Project',
    type: topup ? 'Credits' : 'One-time',
    agency: look.agencyById(sess.metadata?.agency_id ?? '') ?? sess.metadata?.agency_name ?? look.agencyByCustomer(idOf(sess.customer)) ?? '',
    account: topup ? '' : (sess.metadata?.account_name ?? ''),
    amount,
    currency: (sess.currency ?? 'usd').toUpperCase(),
    status: refundStatus(charge?.amount_refunded ?? 0, amount),
    url: charge?.receipt_url ?? null,
  }
}

// ---- filtering and sorting ----------------------------------------------------------------------

export type Filters = { agency: string; account: string; services: string[]; statuses: TxStatus[] }
export const NO_FILTERS: Filters = { agency: '', account: '', services: [], statuses: [] }

// Two agencies can each have an account of the same name, so an account is named with its agency.
export const accountKey = (agency: string, account: string) => `${agency}\n${account}`

export function filterRows(rows: TxRow[], f: Filters): TxRow[] {
  return rows.filter(
    (r) =>
      (!f.agency || r.agency === f.agency) &&
      (!f.account || accountKey(r.agency, r.account) === f.account) &&
      (!f.services.length || f.services.includes(r.service)) &&
      (!f.statuses.length || f.statuses.includes(r.status))
  )
}

export type Sort = 'new' | 'old' | 'high' | 'low' | 'agency' | 'account' | 'service'
export const SORTS: [Sort, string][] = [
  ['new', 'Newest first'],
  ['old', 'Oldest first'],
  ['high', 'Amount: high to low'],
  ['low', 'Amount: low to high'],
  ['agency', 'Agency: A to Z'],
  ['account', 'Account: A to Z'],
  ['service', 'Service: A to Z'],
]

// One page of the list. A page past the end (after filtering) shows the last one.
export function pageOf<T>(list: T[], page: number, size: number): { at: number; pages: number; first: number; shown: T[] } {
  const pages = Math.max(1, Math.ceil(list.length / size))
  const at = Math.min(Math.max(page, 0), pages - 1)
  return { at, pages, first: at * size, shown: list.slice(at * size, at * size + size) }
}

export function sortRows(rows: TxRow[], sort: Sort): TxRow[] {
  const newest = (a: TxRow, b: TxRow) => b.date - a.date
  // Rows with nothing in the column go last.
  const text = (k: 'agency' | 'account' | 'service') => (a: TxRow, b: TxRow) =>
    Number(!a[k]) - Number(!b[k]) || a[k].localeCompare(b[k]) || newest(a, b)
  const by: Record<Sort, (a: TxRow, b: TxRow) => number> = {
    new: newest,
    old: (a, b) => a.date - b.date,
    high: (a, b) => b.amount - a.amount || newest(a, b),
    low: (a, b) => a.amount - b.amount || newest(a, b),
    agency: text('agency'),
    account: text('account'),
    service: text('service'),
  }
  return [...rows].sort(by[sort])
}
