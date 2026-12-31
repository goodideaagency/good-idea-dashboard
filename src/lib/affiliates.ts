import type Stripe from 'stripe'
import { stripe } from '@/lib/stripe'
import { createAdminClient } from '@/lib/supabase/admin'
import { getCreditsPriceIds } from '@/lib/subscriptions'

// Affiliate / referral tracking. See supabase/migrations/0024_affiliates.sql.
//
// Three jobs live here:
//   1. Referral codes: normalize + look up an affiliate from what a member typed.
//   2. The introductory-rate Stripe coupon an affiliate's referrals get.
//   3. The monthly commission statement: what each referred agency actually
//      paid us (Stripe), turned into per-account rows + a commission total.
//
// Commission is always computed from what Stripe says was COLLECTED (paid,
// net of refunds and tax) -- never from list prices -- because the agreement
// only pays on money actually received.

export type Affiliate = {
  id: string
  name: string
  code: string
  contact_email: string | null
  commission_type: 'percent' | 'flat'
  commission_value: number
  commission_months: number | null
  intro_discount_cents: number
  intro_discount_months: number
  intro_discount_percent?: number // instead of a dollar amount, never both
  active: boolean
  notes: string | null
  created_at: string
}

// ---------------------------------------------------------------------------
// Codes + lookup
// ---------------------------------------------------------------------------

// What a member types / what a link carries -> the canonical stored form.
// Uppercase, letters/digits/dashes/underscores only, so "abc1 " == "ABC1".
export function normalizeCode(raw: unknown): string {
  return String(raw ?? '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '')
    .slice(0, 32)
}

// Never throws: if the affiliates table doesn't exist yet (migration not run)
// or the lookup fails, behaves as "no such affiliate" so signup keeps working.
export async function getAffiliateByCode(
  code: string,
  opts: { onlyActive?: boolean } = {}
): Promise<Affiliate | null> {
  const c = normalizeCode(code)
  if (!c) return null
  try {
    const admin = createAdminClient()
    let q = admin.from('affiliates').select('*').eq('code', c)
    if (opts.onlyActive) q = q.eq('active', true)
    const { data } = await q.maybeSingle()
    return (data as Affiliate | null) ?? null
  } catch {
    return null
  }
}

export async function getAffiliateById(id: string): Promise<Affiliate | null> {
  try {
    const admin = createAdminClient()
    const { data } = await admin.from('affiliates').select('*').eq('id', id).maybeSingle()
    return (data as Affiliate | null) ?? null
  } catch {
    return null
  }
}

// One-line description of an affiliate's commission terms.
export function termsSummary(a: Affiliate): string {
  const value =
    a.commission_type === 'percent'
      ? `${Number(a.commission_value)}% of collected fees`
      : `${moneyExact(Math.round(Number(a.commission_value) * 100))} per referred agency, per month`
  const span = a.commission_months
    ? `for ${a.commission_months} month${a.commission_months === 1 ? '' : 's'}`
    : 'for as long as they keep paying'
  return `${value}, ${span}`
}

export function hasIntroDiscount(a: Affiliate): boolean {
  return (a.intro_discount_cents > 0 || Number(a.intro_discount_percent ?? 0) > 0) && a.intro_discount_months > 0
}

// "$50 off" or "20% off".
export function introDiscountText(a: Affiliate): string {
  const percent = Number(a.intro_discount_percent ?? 0)
  return percent > 0 ? `${percent}% off` : `${moneyExact(a.intro_discount_cents)} off`
}

// "$350 for your first 3 months" style copy for a plan priced at `amountCents`.
export function introRateCopy(aff: Affiliate, amountCents: number): string | null {
  if (!hasIntroDiscount(aff)) return null
  const percent = Number(aff.intro_discount_percent ?? 0)
  const off = percent > 0 ? Math.round((amountCents * percent) / 100) : aff.intro_discount_cents
  const discounted = Math.max(0, amountCents - off)
  return `${moneyExact(discounted)}/mo for your first ${aff.intro_discount_months} month${
    aff.intro_discount_months === 1 ? '' : 's'
  }`
}

// ---------------------------------------------------------------------------
// Introductory-rate coupon
// ---------------------------------------------------------------------------

// A repeating Stripe coupon (an amount or a percentage off for N months) restricted to ONE product,
// created on first use and reused after. Restricting to the plan's own
// product is what keeps the discount on the base management rate only --
// surcharges/add-ons/credit plans are different products and never discounted.
// Deterministic id, so concurrent signups can't create duplicates.
//
// THROWS on failure (rather than returning null): silently checking someone
// out at full price after they were promised the intro rate is worse than
// showing an error they can retry.
export async function ensureIntroCoupon(aff: Affiliate, productId: string): Promise<string> {
  const percent = Number(aff.intro_discount_percent ?? 0)
  const size = percent > 0 ? `${String(percent).replace('.', '_')}p` : `${aff.intro_discount_cents}c`
  const id = `aff-${aff.code.toLowerCase()}-${size}-${aff.intro_discount_months}m-${productId}`
  try {
    const existing = await stripe.coupons.retrieve(id)
    if (existing.valid) return existing.id
  } catch (e) {
    if ((e as { code?: string }).code !== 'resource_missing') throw e
  }
  try {
    const created = await stripe.coupons.create({
      id,
      name: `${aff.name} introductory rate`,
      ...(percent > 0 ? { percent_off: percent } : { amount_off: aff.intro_discount_cents, currency: 'usd' }),
      duration: 'repeating',
      duration_in_months: aff.intro_discount_months,
      applies_to: { products: [productId] },
    })
    return created.id
  } catch (e) {
    // Lost a creation race with a concurrent signup -- it exists now.
    const again = await stripe.coupons.retrieve(id)
    if (again.valid) return again.id
    throw e
  }
}

// ---------------------------------------------------------------------------
// Money / date helpers
// ---------------------------------------------------------------------------

export function moneyExact(cents: number): string {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(cents / 100)
}

const TZ = 'America/New_York' // "calendar month" = Good Idea's (Florida) calendar

// 'YYYY-MM' for the month a moment falls in, in Good Idea's timezone.
export function monthKey(d: Date): string {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit' }).formatToParts(d)
  const y = parts.find((p) => p.type === 'year')!.value
  const m = parts.find((p) => p.type === 'month')!.value
  return `${y}-${m}`
}

export function previousMonthKey(now = new Date()): string {
  const [y, m] = monthKey(now).split('-').map(Number)
  const d = new Date(Date.UTC(y, m - 2, 1)) // month index is 0-based; m-1 is "this month", m-2 is last
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`
}

export function periodLabel(period: string): string {
  const [y, m] = period.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString('en-US', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  })
}

function addMonths(d: Date, n: number): Date {
  const out = new Date(d)
  out.setUTCMonth(out.getUTCMonth() + n)
  return out
}

// ---------------------------------------------------------------------------
// Collected fees (from Stripe)
// ---------------------------------------------------------------------------

// One payment we actually collected from a referred agency, already netted of
// tax and refunds.
export type FeeLine = {
  id: string
  agencyId: string
  paidAt: Date
  netCents: number
  subscriptionId: string | null
  kind: 'invoice' | 'topup'
  disputed: boolean
}

// Refunded amount + dispute flag for whatever charge(s) paid an invoice.
// Basil-era API: an invoice no longer points at its charge, so go through the
// invoice's `payments` (expanded by the caller). Invoices settled without a
// card charge (customer balance, out-of-band) simply have none.
async function chargeFacts(
  inv: Stripe.Invoice,
  problems: Set<string>
): Promise<{ refundedCents: number; disputed: boolean }> {
  let refundedCents = 0
  let disputed = false
  const payments = inv.payments?.data ?? []
  for (const p of payments) {
    if (p.status !== 'paid') continue
    try {
      if (p.payment?.type === 'payment_intent' && p.payment.payment_intent) {
        const piId =
          typeof p.payment.payment_intent === 'string' ? p.payment.payment_intent : p.payment.payment_intent.id
        const charges = await stripe.charges.list({ payment_intent: piId, limit: 10 })
        for (const c of charges.data) {
          if (c.status !== 'succeeded') continue
          refundedCents += c.amount_refunded
          if (c.disputed) disputed = true
        }
      } else if (p.payment?.type === 'charge' && p.payment.charge) {
        const cId = typeof p.payment.charge === 'string' ? p.payment.charge : p.payment.charge.id
        const c = await stripe.charges.retrieve(cId)
        refundedCents += c.amount_refunded
        if (c.disputed) disputed = true
      }
    } catch {
      // Left un-netted rather than dropped, and the statement is marked incomplete.
      problems.add(inv.id ?? 'invoice')
    }
  }
  return { refundedCents, disputed }
}

// Every paid invoice + paid credit top-up for these Stripe customers collected
// on/after `since`, netted of tax, refunds and credit notes. Disputed payments
// count as $0 (flagged) until the dispute is resolved.
async function collectFees(agencyId: string, customerIds: string[], since: Date, problems: Set<string>): Promise<FeeLine[]> {
  const out: FeeLine[] = []
  // Invoices can be paid weeks after they're created (retried card), so look
  // back a bit before `since` and filter on the real paid-at date below.
  const createdGte = Math.floor(since.getTime() / 1000) - 60 * 24 * 3600

  for (const customer of [...new Set(customerIds.filter(Boolean))]) {
    try {
      const invoices = await stripe.invoices
        .list({ customer, status: 'paid', created: { gte: createdGte }, limit: 100, expand: ['data.payments'] })
        .autoPagingToArray({ limit: 1000 })
      for (const inv of invoices) {
        const paidAtSec = inv.status_transitions?.paid_at
        if (!paidAtSec) continue
        const paidAt = new Date(paidAtSec * 1000)
        if (paidAt < since) continue

        const total = inv.total ?? 0
        const exTax = inv.total_excluding_tax ?? total
        if (exTax <= 0) continue
        const { refundedCents, disputed } = await chargeFacts(inv, problems)
        // A refund issued through a credit note shows up in BOTH numbers, so
        // take the larger rather than adding them; a credit applied to the
        // customer's balance (no card refund) only shows in the credit-note total.
        const deduction = Math.max(refundedCents, inv.post_payment_credit_notes_amount ?? 0)
        const deductionExTax = total > 0 ? Math.round((deduction * exTax) / total) : deduction
        const netCents = disputed ? 0 : Math.max(0, exTax - deductionExTax)

        const rawSub =
          (inv as unknown as { subscription?: string | { id: string } }).subscription ??
          (inv as unknown as { parent?: { subscription_details?: { subscription?: string } } }).parent
            ?.subscription_details?.subscription ??
          null
        out.push({
          id: inv.id!,
          agencyId,
          paidAt,
          netCents,
          subscriptionId: typeof rawSub === 'string' ? rawSub : (rawSub?.id ?? null),
          kind: 'invoice',
          disputed,
        })
      }
    } catch {
      // One customer failing to load shouldn't blank the whole statement.
      problems.add(customer)
    }

    // Credit top-ups are one-time Checkout payments, which never become invoices.
    try {
      const sessions = await stripe.checkout.sessions
        .list({ customer, limit: 100, expand: ['data.payment_intent.latest_charge'] })
        .autoPagingToArray({ limit: 500 })
      for (const s of sessions) {
        if (s.mode !== 'payment' || s.metadata?.credit_topup !== 'true' || s.payment_status !== 'paid') continue
        const pi = s.payment_intent && typeof s.payment_intent === 'object' ? s.payment_intent : null
        const charge = pi?.latest_charge && typeof pi.latest_charge === 'object' ? pi.latest_charge : null
        const paidAt = new Date((charge?.created ?? s.created) * 1000)
        if (paidAt < since) continue
        const exTax = (s.amount_total ?? 0) - (s.total_details?.amount_tax ?? 0)
        if (exTax <= 0) continue
        const disputed = !!charge?.disputed
        const refunded = charge?.amount_refunded ?? 0
        const total = s.amount_total ?? 0
        const refundedExTax = total > 0 ? Math.round((refunded * exTax) / total) : refunded
        out.push({
          id: s.id,
          agencyId,
          paidAt,
          netCents: disputed ? 0 : Math.max(0, exTax - refundedExTax),
          subscriptionId: null,
          kind: 'topup',
          disputed,
        })
      }
    } catch {
      problems.add(customer)
    }
  }
  return out
}

// ---------------------------------------------------------------------------
// Referred agencies
// ---------------------------------------------------------------------------

export type ReferredSub = {
  stripe_subscription_id: string | null
  stripe_customer_id: string | null
  stripe_price_id: string | null
  product_name: string | null
  status: string | null
  created_at: string
  account_name: string | null
}

export type ReferredAgency = {
  id: string
  name: string
  referredAt: Date
  source: 'code' | 'manual' | null
  subs: ReferredSub[]
  customerIds: string[]
  creditPriceIds: Set<string>
}

const LIVE_STATUSES = new Set(['active', 'past_due'])

// "Active, paying Referred Account": a live managed service. The agency-level
// credit plan isn't a Referred Account (it isn't an ad account we manage).
export function hasLiveManagedAccount(a: ReferredAgency): boolean {
  return a.subs.some(
    (s) => s.status && LIVE_STATUSES.has(s.status) && !(s.stripe_price_id && a.creditPriceIds.has(s.stripe_price_id))
  )
}

export async function listReferredAgencies(affiliateId: string): Promise<ReferredAgency[]> {
  const admin = createAdminClient()
  const { data: agencies } = await admin
    .from('agencies')
    .select('id, name, stripe_customer_id, referred_at, referral_source, created_at')
    .eq('affiliate_id', affiliateId)
    .order('referred_at', { ascending: true })
  if (!agencies?.length) return []

  const { data: subs } = await admin
    .from('subscriptions')
    .select(
      'agency_id, stripe_subscription_id, stripe_customer_id, stripe_price_id, product_name, status, created_at, accounts(name)'
    )
    .in(
      'agency_id',
      agencies.map((a) => a.id)
    )

  const priceIds = [...new Set((subs ?? []).map((s) => s.stripe_price_id).filter((v): v is string => !!v))]
  const creditPriceIds = await getCreditsPriceIds(priceIds)

  return agencies.map((a) => {
    const mine: ReferredSub[] = (subs ?? [])
      .filter((s) => s.agency_id === a.id)
      .map((s) => ({
        stripe_subscription_id: s.stripe_subscription_id,
        stripe_customer_id: s.stripe_customer_id,
        stripe_price_id: s.stripe_price_id,
        product_name: s.product_name,
        status: s.status,
        created_at: s.created_at,
        account_name: (s.accounts as unknown as { name?: string } | null)?.name ?? null,
      }))
    const customerIds = [a.stripe_customer_id, ...mine.map((s) => s.stripe_customer_id)].filter(
      (v): v is string => !!v
    )
    return {
      id: a.id,
      name: a.name,
      referredAt: new Date(a.referred_at ?? a.created_at),
      source: (a.referral_source as 'code' | 'manual' | null) ?? null,
      subs: mine,
      customerIds,
      creditPriceIds,
    }
  })
}

// ---------------------------------------------------------------------------
// Statements
// ---------------------------------------------------------------------------

export type StatementLine = {
  agencyId: string
  agencyName: string
  label: string // e.g. "Joe's Plumbing — White Label PPC"
  startDate: string | null // ISO date the referred account started
  feesCents: number // collected fees this period (net of tax/refunds)
  commissionCents: number
  note?: string
}

export type Adjustment = { period: string; cents: number }

export type Statement = {
  period: string
  lines: StatementLine[]
  feesCents: number
  commissionCents: number
  adjustments: Adjustment[]
  adjustmentsCents: number
  totalCents: number
  // Set once this period has been marked paid; the numbers above are then the
  // frozen snapshot rather than a live recompute.
  paid: { paidAt: string; paidBy: string | null; reference: string | null } | null
}

type StoredStatement = {
  period: string
  commission_cents: number
  adjustments_cents: number
  total_cents: number
  lines: StatementLine[]
  adjustments: Adjustment[]
  payment_reference: string | null
  paid_at: string
  paid_by: string | null
}

export async function listStoredStatements(affiliateId: string): Promise<StoredStatement[]> {
  const admin = createAdminClient()
  const { data } = await admin
    .from('affiliate_statements')
    .select(
      'period, commission_cents, adjustments_cents, total_cents, lines, adjustments, payment_reference, paid_at, paid_by'
    )
    .eq('affiliate_id', affiliateId)
    .order('period', { ascending: false })
  return (data ?? []) as StoredStatement[]
}

// Everything needed to compute any period's statement for an affiliate, from
// one pass over Stripe (so recomputing earlier months for adjustments is free).
export type CommissionData = {
  affiliate: Affiliate
  agencies: ReferredAgency[]
  fees: FeeLine[] // already filtered to each agency's commission window
  incomplete: boolean // something could not be read from Stripe
}

export async function loadCommissionData(affiliate: Affiliate): Promise<CommissionData> {
  const agencies = await listReferredAgencies(affiliate.id)
  const problems = new Set<string>()
  const all = await Promise.all(agencies.map((a) => collectFees(a.id, a.customerIds, a.referredAt, problems)))
  const byAgency = new Map(agencies.map((a) => [a.id, a]))

  const fees = all.flat().filter((f) => {
    const a = byAgency.get(f.agencyId)!
    if (affiliate.commission_months == null) return true
    return f.paidAt < addMonths(a.referredAt, affiliate.commission_months)
  })
  return { affiliate, agencies, fees, incomplete: problems.size > 0 }
}

// Commission rows for one calendar month (no adjustments, no freezing).
export function buildPeriodLines(data: CommissionData, period: string): StatementLine[] {
  const { affiliate, agencies, fees } = data
  const lines = new Map<string, StatementLine>()
  const agencyById = new Map(agencies.map((a) => [a.id, a]))
  const activeAgencyIds = new Set(agencies.filter(hasLiveManagedAccount).map((a) => a.id))

  for (const f of fees) {
    if (monthKey(f.paidAt) !== period) continue
    const agency = agencyById.get(f.agencyId)!
    const sub = f.subscriptionId ? agency.subs.find((s) => s.stripe_subscription_id === f.subscriptionId) : undefined
    const isCreditPlan = !!(sub?.stripe_price_id && agency.creditPriceIds.has(sub.stripe_price_id))

    let key: string
    let label: string
    let startDate: string | null = null
    let agencyLevel = false
    if (f.kind === 'topup') {
      key = `${agency.id}|topup`
      label = 'Credit top-ups'
      agencyLevel = true
    } else if (!sub) {
      key = `${agency.id}|other`
      label = 'Other charges'
      agencyLevel = true
    } else if (isCreditPlan) {
      key = `${agency.id}|credits`
      label = `Agency credits plan${sub.product_name ? ` — ${sub.product_name}` : ''}`
      agencyLevel = true
    } else {
      key = `${agency.id}|${sub.stripe_subscription_id}`
      label = `${sub.account_name ?? 'Account'}${sub.product_name ? ` — ${sub.product_name}` : ''}`
      startDate = sub.created_at
    }

    const row =
      lines.get(key) ??
      ({
        agencyId: agency.id,
        agencyName: agency.name,
        label,
        startDate,
        feesCents: 0,
        commissionCents: 0,
      } as StatementLine)

    // Agency-level fees (credits, top-ups, one-offs) only earn commission
    // while the member still has a live managed account -- the agreement pays
    // "for as long as that Member has at least one active, paying Referred
    // Account", and a credit plan on its own isn't one.
    if (agencyLevel && !activeAgencyIds.has(agency.id)) {
      row.note = 'No active managed account — no commission'
      row.feesCents += f.netCents
      lines.set(key, row)
      continue
    }

    row.feesCents += f.netCents
    if (f.disputed) row.note = 'Disputed payment excluded until resolved'
    lines.set(key, row)
  }

  const rows = [...lines.values()]
  if (affiliate.commission_type === 'percent') {
    for (const r of rows) {
      if (r.note?.startsWith('No active managed account')) continue
      r.commissionCents = Math.round((r.feesCents * Number(affiliate.commission_value)) / 100)
    }
  } else {
    // Flat: one fixed fee per referred agency for each month it had collected
    // fees inside the commission window (not per account).
    const flatCents = Math.round(Number(affiliate.commission_value) * 100)
    const paidAgencies = new Set(rows.filter((r) => r.feesCents > 0 && !r.note?.startsWith('No active')).map((r) => r.agencyId))
    for (const agencyId of paidAgencies) {
      const a = agencyById.get(agencyId)!
      rows.push({
        agencyId,
        agencyName: a.name,
        label: 'Flat referral fee',
        startDate: a.referredAt.toISOString(),
        feesCents: 0,
        commissionCents: flatCents,
      })
    }
  }
  return rows.sort((a, b) => a.agencyName.localeCompare(b.agencyName) || a.label.localeCompare(b.label))
}

function sum(lines: StatementLine[], k: 'feesCents' | 'commissionCents'): number {
  return lines.reduce((s, l) => s + l[k], 0)
}

// The statement for one period. If it was already marked paid, returns the
// frozen snapshot. Otherwise a live computation, including adjustments: any
// earlier paid month whose commission has since changed (refund, chargeback,
// resolved dispute) and hasn't already been settled in a later statement.
export function buildStatement(data: CommissionData, period: string, stored: StoredStatement[]): Statement {
  const frozen = stored.find((s) => s.period === period)
  if (frozen) {
    return {
      period,
      lines: frozen.lines,
      feesCents: sum(frozen.lines, 'feesCents'),
      commissionCents: frozen.commission_cents,
      adjustments: frozen.adjustments,
      adjustmentsCents: frozen.adjustments_cents,
      totalCents: frozen.total_cents,
      paid: { paidAt: frozen.paid_at, paidBy: frozen.paid_by, reference: frozen.payment_reference },
    }
  }

  const lines = buildPeriodLines(data, period)
  const commissionCents = sum(lines, 'commissionCents')

  const adjustments: Adjustment[] = []
  for (const prior of stored) {
    if (prior.period >= period) continue
    const settled = stored
      .flatMap((s) => s.adjustments)
      .filter((a) => a.period === prior.period)
      .reduce((s, a) => s + a.cents, 0)
    const recomputed = sum(buildPeriodLines(data, prior.period), 'commissionCents')
    const delta = recomputed - prior.commission_cents - settled
    if (delta !== 0) adjustments.push({ period: prior.period, cents: delta })
  }
  const adjustmentsCents = adjustments.reduce((s, a) => s + a.cents, 0)

  return {
    period,
    lines,
    feesCents: sum(lines, 'feesCents'),
    commissionCents,
    adjustments,
    adjustmentsCents,
    totalCents: commissionCents + adjustmentsCents,
    paid: null,
  }
}

function csvCell(v: string | number | null): string {
  let s = v == null ? '' : String(v)
  if (/^[=+@\t\r]|^-(?![0-9])/.test(s)) s = `'${s}`
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

// The per-payout report the agreement requires: each referred account, its
// start date, fees collected that month, and the commission paid.
export function statementToCsv(aff: Affiliate, st: Statement): string {
  const rows: (string | number | null)[][] = [
    ['Affiliate', aff.name],
    ['Period', periodLabel(st.period)],
    [],
    ['Agency', 'Referred account', 'Start date', 'Fees collected', 'Commission', 'Note'],
    ...st.lines.map((l) => [
      l.agencyName,
      l.label,
      l.startDate ? l.startDate.slice(0, 10) : '',
      (l.feesCents / 100).toFixed(2),
      (l.commissionCents / 100).toFixed(2),
      l.note ?? '',
    ]),
    [],
    ['', '', 'Total', (st.feesCents / 100).toFixed(2), (st.commissionCents / 100).toFixed(2), ''],
    ...st.adjustments.map((a) => ['', `Adjustment for ${periodLabel(a.period)}`, '', '', (a.cents / 100).toFixed(2), '']),
    ['', '', 'Total payout', '', (st.totalCents / 100).toFixed(2), ''],
  ]
  return rows.map((r) => r.map(csvCell).join(',')).join('\n') + '\n'
}
