// The billing jobs a Super Admin can do by hand. Same rules as the old admin screens. The caller
// must already have checked who is asking.

import { createAdminClient } from '@/lib/supabase/admin'
import { stripe } from '@/lib/stripe'
import { upsertSubscriptionFromStripe } from '@/lib/subscriptions'
import { grantAgencyCredits, NEVER_EXPIRES_DAYS } from '@/lib/credits'

export type Result = { ok: true; message: string } | { ok: false; error: string }
const no = (error: string): Result => ({ ok: false, error })

// Every credit pack sold by hand must exist as a PAID Stripe invoice on one of the agency's Stripe
// customers: that is what puts it in their billing history. The invoice id is also the key that stops
// one invoice from granting credits twice.
export async function grantCredits(input: {
  agencyId: string
  amount: number
  neverExpires: boolean
  invoiceId: string
  note: string
  createdBy: string
}): Promise<Result> {
  const { agencyId, amount, invoiceId } = input
  if (!Number.isInteger(amount) || amount <= 0 || amount > 100000) return no('Enter a whole number of credits greater than 0.')
  if (!invoiceId) return no('A paid Stripe invoice ID is required.')

  const db = createAdminClient()
  const { data: agency } = await db.from('agencies').select('id, stripe_customer_id').eq('id', agencyId).maybeSingle()
  if (!agency) return no('Agency not found.')
  const { data: subs } = await db.from('subscriptions').select('stripe_customer_id').eq('agency_id', agencyId)
  const customers = new Set([agency.stripe_customer_id, ...(subs ?? []).map((s) => s.stripe_customer_id)].filter(Boolean) as string[])

  try {
    const invoice = await stripe.invoices.retrieve(invoiceId)
    const customer = typeof invoice.customer === 'string' ? invoice.customer : invoice.customer?.id
    if (invoice.status !== 'paid') return no(`That invoice is "${invoice.status}", not paid yet.`)
    if (!customer || !customers.has(customer)) return no("That invoice belongs to a Stripe customer that isn't linked to this agency.")
  } catch {
    return no('Could not find that invoice in Stripe.')
  }

  try {
    await grantAgencyCredits(agencyId, amount, 'manual', {
      note: input.note || 'Credit pack purchase',
      createdBy: input.createdBy,
      stripeEventId: invoiceId,
      ...(input.neverExpires ? { expiresInDays: NEVER_EXPIRES_DAYS } : {}),
    })
  } catch {
    return no('Could not grant credits.')
  }
  return { ok: true, message: `Granted ${amount} credits` }
}

// A subscription created straight in Stripe, tied to an account so it behaves like one bought here.
export async function attachSubscription(input: {
  agencyId: string
  subscriptionId: string
  accountId: string
  name: string
  website: string
}): Promise<Result> {
  const { agencyId, subscriptionId } = input
  if (!/^sub_[A-Za-z0-9]+$/.test(subscriptionId)) return no('Enter a Stripe subscription ID, which starts with sub_.')

  const db = createAdminClient()
  const { data: agency } = await db.from('agencies').select('id, name').eq('id', agencyId).maybeSingle()
  if (!agency) return no('Agency not found.')

  // Look the subscription up before creating anything, so a mistyped ID leaves no empty account.
  try {
    await stripe.subscriptions.retrieve(subscriptionId)
  } catch {
    return no('Could not find that subscription in Stripe.')
  }

  let account: { id: string; name: string } | null
  if (input.accountId) {
    const { data } = await db.from('accounts').select('id, name').eq('id', input.accountId).eq('agency_id', agencyId).maybeSingle()
    account = data
    if (!account) return no('Account not found.')
  } else {
    if (!input.name) return no('Business name is required.')
    const { data } = await db.from('accounts').insert({ agency_id: agencyId, name: input.name, website: input.website || null }).select('id, name').single()
    account = data
    if (!account) return no('Could not create the account.')
  }

  try {
    const subscription = await stripe.subscriptions.update(subscriptionId, {
      metadata: { account_id: account.id, account_name: account.name, agency_id: agency.id, agency_name: agency.name },
    })
    const customer = typeof subscription.customer === 'string' ? subscription.customer : subscription.customer.id
    await stripe.customers.update(customer, { metadata: { agency_id: agency.id, agency_name: agency.name } })
    await upsertSubscriptionFromStripe(subscription)
  } catch {
    return no('Could not update that subscription in Stripe.')
  }
  return { ok: true, message: 'Subscription attached' }
}

// Fills the price and interval on subscription rows that predate those columns. Safe to re-run.
export async function syncSubscriptionAmounts(): Promise<Result> {
  const db = createAdminClient()
  const { data: rows } = await db.from('subscriptions').select('id, stripe_price_id').is('amount_cents', null).not('stripe_price_id', 'is', null)
  const cache = new Map<string, { amount: number | null; interval: string | null }>()
  for (const row of rows ?? []) {
    const priceId = row.stripe_price_id as string
    if (!cache.has(priceId)) {
      try {
        const price = await stripe.prices.retrieve(priceId)
        cache.set(priceId, { amount: price.unit_amount, interval: price.recurring?.interval ?? null })
      } catch {
        cache.set(priceId, { amount: null, interval: null })
      }
    }
    const info = cache.get(priceId)!
    await db.from('subscriptions').update({ amount_cents: info.amount, interval: info.interval }).eq('id', row.id)
  }
  const n = rows?.length ?? 0
  return { ok: true, message: `Synced ${n} subscription${n === 1 ? '' : 's'}` }
}

// Writes agency and account names onto each Stripe subscription and customer. Metadata only, which
// Stripe does not treat as a billing change. Safe to re-run.
export async function backfillSubscriptionMetadata(): Promise<Result> {
  const db = createAdminClient()
  const { data: subs } = await db
    .from('subscriptions')
    .select('stripe_subscription_id, account_id, agency_id, accounts(name), agencies(name)')
    .not('stripe_subscription_id', 'is', null)
  const customers = new Set<string>()
  let updated = 0
  let skipped = 0
  for (const s of subs ?? []) {
    const account_name = (s.accounts as { name?: string } | null)?.name
    const agency_name = (s.agencies as { name?: string } | null)?.name
    if (!account_name || !agency_name || !s.account_id || !s.agency_id) {
      skipped++
      continue
    }
    try {
      const subscription = await stripe.subscriptions.update(s.stripe_subscription_id as string, {
        metadata: { account_id: s.account_id, account_name, agency_id: s.agency_id, agency_name },
      })
      updated++
      const customer = typeof subscription.customer === 'string' ? subscription.customer : subscription.customer.id
      if (!customers.has(customer)) {
        customers.add(customer)
        await stripe.customers.update(customer, { metadata: { agency_id: s.agency_id, agency_name } })
      }
    } catch {
      skipped++
    }
  }
  return { ok: true, message: `Backfilled ${updated}${skipped ? `, ${skipped} skipped` : ''}` }
}
