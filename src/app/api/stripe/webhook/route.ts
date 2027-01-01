import { NextRequest, NextResponse, after } from 'next/server'
import type Stripe from 'stripe'
import { revalidatePath } from 'next/cache'
import { stripe } from '@/lib/stripe'
import { upsertSubscriptionFromStripe } from '@/lib/subscriptions'
import { createAdminClient } from '@/lib/supabase/admin'
import { forfeitAgencyCredits, grantAgencyCredits, grantTopupCredits } from '@/lib/credits'
import { provisionSignupAgency } from '@/lib/signup'
import { recordPaidProject } from '@/lib/paid-projects'
import { createPaymentNotification } from '@/lib/payment-notifications'
import {
  notifyPaymentFailed,
  notifySubscriptionEnding,
  notifyNewAgency,
} from '@/lib/admin-notify'

// Only these billing reasons grant credits -- 'subscription_create' is the
// first invoice (signup), 'subscription_cycle' is a renewal. Other reasons
// (proration from a plan change, etc.) don't, so switching plans mid-cycle
// never double-grants.
const GRANT_SOURCE: Record<string, 'subscription_initial' | 'subscription_renewal'> = {
  subscription_create: 'subscription_initial',
  subscription_cycle: 'subscription_renewal',
}

// Looks up the subscription's agency/account/plan from OUR OWN already-synced
// `subscriptions` table (kept current by upsertSubscriptionFromStripe on
// every customer.subscription.* event) rather than re-fetching from Stripe --
// simpler, and it's exactly the same name shown everywhere else in the app.
// If it isn't in our table yet, it is fetched and recorded first. No-ops for
// a subscription that isn't tied to one of our agencies.
async function notifyInvoiceOutcome(
  invoice: Stripe.Invoice,
  subscriptionId: string,
  kind: 'payment_failed' | 'payment_succeeded'
): Promise<void> {
  const admin = createAdminClient()
  const find = () =>
    admin
      .from('subscriptions')
      .select('agency_id, account_id, product_name, accounts(name)')
      .eq('stripe_subscription_id', subscriptionId)
      .maybeSingle()
  let { data: sub } = await find()
  if (!sub) {
    // A first payment can arrive before the event that creates our record.
    await upsertSubscriptionFromStripe(await stripe.subscriptions.retrieve(subscriptionId))
    sub = (await find()).data
  }
  if (!sub?.agency_id) return

  await createPaymentNotification({
    agencyId: sub.agency_id,
    accountId: sub.account_id,
    kind,
    productName: sub.product_name ?? 'Subscription',
    accountName: (sub.accounts as { name?: string } | null)?.name ?? null,
    amountCents: kind === 'payment_failed' ? invoice.amount_due : invoice.amount_paid,
    currency: invoice.currency,
    hostedInvoiceUrl: invoice.hosted_invoice_url ?? null,
    stripeInvoiceId: invoice.id ?? `${subscriptionId}-${invoice.created}`,
  })
}

// Stripe calls this endpoint whenever something changes. We verify the
// signature (so only real Stripe requests are accepted), then keep our
// subscription records in sync — renewals, cancellations, failed payments, etc.
export async function POST(request: NextRequest) {
  const body = await request.text()
  const signature = request.headers.get('stripe-signature')
  const secret = process.env.STRIPE_WEBHOOK_SECRET

  if (!signature || !secret) {
    return new NextResponse('Missing signature or secret', { status: 400 })
  }

  let event: Stripe.Event
  try {
    event = stripe.webhooks.constructEvent(body, signature, secret)
  } catch (err) {
    console.error('Webhook signature verification failed:', err)
    return new NextResponse('Invalid signature', { status: 400 })
  }

  try {
    if (event.type.startsWith('customer.subscription.')) {
      const reported = event.data.object as Stripe.Subscription
      // Stripe may deliver events late or out of order, so act on how the subscription is now, not on
      // how it was when this event was made.
      const sub = await stripe.subscriptions.retrieve(reported.id).catch((err: { code?: string }) => {
        if (err?.code === 'resource_missing') return reported
        throw err
      })
      await upsertSubscriptionFromStripe(sub)

      // Tell our team about a cancellation: either it just took effect, or it
      // was just scheduled for the end of the period. Runs after the response
      // so it can never delay Stripe or trigger a retry; admin-notify.ts
      // de-duplicates re-deliveries.
      if (event.type === 'customer.subscription.deleted') {
        after(() =>
          notifySubscriptionEnding({
            kind: 'subscription_canceled',
            stripeSubscriptionId: sub.id,
            endsAt: reported.ended_at ?? reported.canceled_at,
          })
        )
      } else if (
        event.type === 'customer.subscription.updated' &&
        reported.cancel_at_period_end &&
        event.data.previous_attributes?.cancel_at_period_end === false
      ) {
        after(() =>
          notifySubscriptionEnding({
            kind: 'cancellation_scheduled',
            stripeSubscriptionId: sub.id,
            endsAt: reported.cancel_at,
          })
        )
      }

      const agencyId = sub.metadata?.agency_id
      if (agencyId) {
        const admin = createAdminClient()

        // Coming back from a full cancellation should be as frictionless as
        // possible -- the moment this agency has a real subscription again,
        // un-hide them from the active agencies list automatically instead
        // of requiring an admin to notice and manually restore them. Only
        // touches agencies currently archived, so it's a no-op otherwise.
        if (sub.status === 'active' || sub.status === 'trialing') {
          await admin.from('agencies').update({ archived: false }).eq('id', agencyId).eq('archived', true)
        }

        // Credits are agency-scoped and keep their normal lifecycle on a
        // single cancellation/downgrade -- but if the agency now has zero
        // subscriptions left at all, the whole relationship ended: any
        // remaining credits are forfeited, and the agency is archived so it
        // stops inflating the active-agency counts/MRR (their login access
        // is untouched -- they can still sign in to an empty dashboard and
        // add a new service whenever they come back).
        //
        // Only treat THIS subscription as having genuinely ended if its
        // status is a terminal one -- 'past_due'/'unpaid'/'incomplete' are
        // Stripe's recoverable dunning states (Smart Retries can run for
        // weeks before an actual cancellation), and this handler fires on
        // every customer.subscription.updated, including the moment a card
        // first fails. Forfeiting/archiving here on a recoverable status
        // would end the relationship the instant a card fails, with no way
        // back even if they fix it the same day -- confirmed this was
        // possible before this fix, via code review ahead of Digitac/Pixan
        // going live.
        const relationshipMayHaveEnded = sub.status === 'canceled' || sub.status === 'incomplete_expired'
        if (relationshipMayHaveEnded) {
          const { count } = await admin
            .from('subscriptions')
            .select('id', { count: 'exact', head: true })
            .eq('agency_id', agencyId)
            // One whose last payment failed is still a live service that can recover.
            .in('status', ['active', 'trialing', 'past_due', 'unpaid'])
          if ((count ?? 0) === 0) {
            await forfeitAgencyCredits(agencyId)
            await admin.from('agencies').update({ archived: true }).eq('id', agencyId)
            revalidatePath('/dashboard', 'layout')
            revalidatePath('/admin')
          }
        }
      }
    }

    if (event.type === 'checkout.session.completed') {
      const session = event.data.object as Stripe.Checkout.Session

      if (session.mode === 'subscription' && session.metadata?.signup === 'true') {
        // Primary path for turning a signup checkout into a real agency --
        // the checkout return page also calls this (idempotent) as a
        // fallback in case this event is delayed or never delivered.
        const provisioned = await provisionSignupAgency(session)
        if (provisioned) {
          after(() =>
            notifyNewAgency({
              agencyId: provisioned.agencyId,
              agencyName: session.metadata?.agency_name ?? '',
              ownerName: session.metadata?.owner_name,
              ownerEmail: session.metadata?.owner_email,
              priceId: session.metadata?.price_id,
            })
          )
        }
      }

      if (session.mode === 'payment' && session.metadata?.credit_topup === 'true') {
        // Primary path for a credit top-up purchase -- the checkout return
        // page also calls this (idempotent, on the session id) as a
        // fallback in case this event is delayed or never delivered. Before
        // this fallback existed, a lost webhook here meant real money
        // charged with no credits ever granted and nothing to catch it.
        await grantTopupCredits(session)
        revalidatePath('/dashboard', 'layout')
      }

      if (session.mode === 'payment' && session.metadata?.paid_project) {
        // A one-off project paid in dollars. Recorded here so it shows as
        // waiting for its form even if the buyer never comes back.
        await recordPaidProject(session)
        revalidatePath('/dashboard', 'layout')
      }
    }

    if (event.type === 'invoice.paid') {
      const invoice = event.data.object as Stripe.Invoice
      const source = GRANT_SOURCE[invoice.billing_reason ?? '']
      // As of API version 2025-03-31.basil, invoices no longer have a
      // top-level `subscription` field -- it moved under
      // parent.subscription_details.subscription. Reading the old field
      // silently returned undefined here, which meant this whole block was
      // a no-op for every invoice: no error, no retry, just no credits ever
      // granted -- confirmed live on the "Good Buddies" signup.
      const invoiceSub = invoice.parent?.subscription_details?.subscription
      const subId = typeof invoiceSub === 'string' ? invoiceSub : invoiceSub?.id

      if (source && subId) {
        const subscription = await stripe.subscriptions.retrieve(subId, {
          expand: ['items.data.price.product'],
        })
        const agencyId = subscription.metadata?.agency_id
        const product = subscription.items.data[0]?.price?.product as Stripe.Product | undefined
        const creditsPerCycle = Number(product?.metadata?.credits_per_cycle ?? 0)

        if (creditsPerCycle > 0 && !agencyId) {
          // For a brand-new signup, this subscription's agency_id gets
          // tagged by provisionSignupAgency in response to a SEPARATE event
          // (checkout.session.completed), and Stripe doesn't guarantee that
          // arrives before this one. Rather than silently losing the grant,
          // fail so Stripe retries this delivery later -- by then tagging
          // has almost certainly happened.
          throw new Error(`invoice.paid for ${subId}: credits-granting subscription has no agency_id yet`)
        }

        if (agencyId && creditsPerCycle > 0) {
          await grantAgencyCredits(agencyId, creditsPerCycle, source, {
            stripeEventId: event.id,
            note: `${product?.name ?? 'Subscription'} — ${invoice.billing_reason}`,
          })
          revalidatePath('/dashboard', 'layout')
        }
      }

      // General "payment received" notification -- every successful
      // invoice on a subscription we track, managed service or credit
      // plan alike, not just the credits-granting ones handled above.
      if (subId) {
        await notifyInvoiceOutcome(invoice, subId, 'payment_succeeded')
        revalidatePath('/dashboard', 'layout')
      }
    }

    if (event.type === 'invoice.payment_failed') {
      const invoice = event.data.object as Stripe.Invoice
      const invoiceSub = invoice.parent?.subscription_details?.subscription
      const subId = typeof invoiceSub === 'string' ? invoiceSub : invoiceSub?.id
      if (subId) {
        // Tell our team too: one email per failed invoice, however many times
        // Stripe retries it (de-duplicated in admin-notify.ts).
        if (invoice.id) {
          const failedInvoiceId = invoice.id
          after(() =>
            notifyPaymentFailed({
              stripeSubscriptionId: subId,
              invoiceId: failedInvoiceId,
              amountCents: invoice.amount_due,
              currency: invoice.currency,
              attemptCount: invoice.attempt_count,
              hostedInvoiceUrl: invoice.hosted_invoice_url ?? null,
            })
          )
        }
        await notifyInvoiceOutcome(invoice, subId, 'payment_failed')
        revalidatePath('/dashboard', 'layout')
      }
    }
  } catch (err) {
    console.error('Webhook handler error:', err)
    return new NextResponse('Handler error', { status: 500 })
  }

  return NextResponse.json({ received: true })
}
