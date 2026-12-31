import { stripe } from '@/lib/stripe'
import { createAdminClient } from '@/lib/supabase/admin'
import { MANAGED_SERVICES, PAID_PROJECTS } from '@/lib/service-catalog'
import { serviceBySlug, templateKey } from '@/lib/services'
import { invoiceRow, sessionRow, type Lookup, type TxRow, type Window } from '@/lib/transaction-rows'

export type Transactions = { rows: TxRow[]; agencies: string[]; accounts: { agency: string; name: string }[] }

const EVERY = { limit: 10000 } // the most Stripe's paging helper will collect

// Every payment in the date window. Reads across all agencies with the service key, so call it only
// after checking the person is a Super Admin. Throws on failure: an empty list must mean "none".
export async function loadTransactions(window: Window): Promise<Transactions> {
  const created = window.gte || window.lt ? { ...(window.gte && { gte: window.gte }), ...(window.lt && { lt: window.lt }) } : undefined
  const db = createAdminClient()

  const [invoices, sessions, refunds, products, agencies, accounts, subs] = await Promise.all([
    stripe.invoices.list({ limit: 100, created, expand: ['data.payments'] }).autoPagingToArray(EVERY),
    stripe.checkout.sessions
      .list({ limit: 100, created, expand: ['data.line_items', 'data.payment_intent.latest_charge'] })
      .autoPagingToArray(EVERY),
    // A refund always comes after its payment, so none older than the window's start can matter.
    stripe.refunds.list({ limit: 100, ...(window.gte && { created: { gte: window.gte } }) }).autoPagingToArray(EVERY),
    stripe.products.list({ limit: 100 }).autoPagingToArray(EVERY),
    db.from('agencies').select('id, name, stripe_customer_id'),
    db.from('accounts').select('name, agency_id'),
    db.from('subscriptions').select('stripe_subscription_id, stripe_customer_id, product_name, accounts(name), agencies(name)'),
  ])
  const failed = agencies.error ?? accounts.error ?? subs.error
  if (failed) throw new Error(`Could not load names for transactions: ${failed.message}`)

  const agencyById = new Map((agencies.data ?? []).map((a) => [a.id as string, a.name as string]))
  const agencyByCustomer = new Map<string, string>()
  for (const a of agencies.data ?? []) if (a.stripe_customer_id) agencyByCustomer.set(a.stripe_customer_id as string, a.name as string)

  const bySubscription = new Map<string, { agency?: string; account?: string; product?: string }>()
  for (const s of subs.data ?? []) {
    const agency = (s.agencies as { name?: string } | null)?.name
    bySubscription.set(s.stripe_subscription_id as string, {
      agency,
      account: (s.accounts as { name?: string } | null)?.name,
      product: (s.product_name as string | null) ?? undefined,
    })
    // An agency that moved here can pay from several Stripe customers.
    if (agency && s.stripe_customer_id) agencyByCustomer.set(s.stripe_customer_id as string, agency)
  }

  // Our own services go by the name used everywhere else; other prices keep Stripe's product name.
  const serviceByPrice = new Map<string, string>()
  for (const s of MANAGED_SERVICES) serviceByPrice.set(s.priceId, serviceBySlug(templateKey(s.key))?.label ?? s.label)
  for (const p of PAID_PROJECTS) serviceByPrice.set(p.priceId, p.label)
  const productName = new Map(products.map((p) => [p.id, p.name]))

  const returned = new Map<string, number>()
  for (const r of refunds) {
    const intent = typeof r.payment_intent === 'string' ? r.payment_intent : r.payment_intent?.id
    if (intent && r.status !== 'failed' && r.status !== 'canceled') returned.set(intent, (returned.get(intent) ?? 0) + r.amount)
  }

  const look: Lookup = {
    subscription: (id) => bySubscription.get(id),
    agencyById: (id) => agencyById.get(id),
    agencyByCustomer: (id) => agencyByCustomer.get(id),
    serviceByPrice: (id) => serviceByPrice.get(id),
    productName: (id) => productName.get(id),
    refunded: (intent) => returned.get(intent) ?? 0,
  }
  const rows = [...invoices.map((i) => invoiceRow(i, look)), ...sessions.map((s) => sessionRow(s, look))].filter((r): r is TxRow => r !== null)

  return {
    rows,
    agencies: [...agencyById.values()],
    accounts: (accounts.data ?? []).map((a) => ({ agency: agencyById.get(a.agency_id as string) ?? '', name: a.name as string })),
  }
}
