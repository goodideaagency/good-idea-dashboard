import type Stripe from 'stripe'
import { stripe } from '@/lib/stripe'
import { createAdminClient } from '@/lib/supabase/admin'
import { upsertSubscriptionFromStripe } from '@/lib/subscriptions'
import { getManagedServiceByPriceId } from '@/lib/service-catalog'
import { getAffiliateByCode } from '@/lib/affiliates'

// "Good Idea Clients" ClickUp Space -- every agency's own Folder (and in turn
// every client List) lives under this one, fixed Space.

export type SignupProvisionResult = { agencyId: string; priceId: string; kind: 'managed' | 'credits' }

// Turns a completed signup Checkout Session into a real agency: creates the
// agency row + its ClickUp Folder, invites the owner's login (the DB trigger
// attaches them to this agency via agency_id in the invite metadata -- see
// migration 0004), and tags the subscription/customer with our usual
// metadata. Idempotent on the Stripe customer id, so it's safe to call from
// both the webhook (primary) and the checkout return page (fallback) without
// risk of double-creating anything if both happen to run.
export async function provisionSignupAgency(
  session: Stripe.Checkout.Session
): Promise<SignupProvisionResult | null> {
  const agencyName = session.metadata?.agency_name
  const ownerName = session.metadata?.owner_name
  const ownerEmail = session.metadata?.owner_email
  const priceId = session.metadata?.price_id
  const customerId = typeof session.customer === 'string' ? session.customer : session.customer?.id
  const subscriptionId =
    typeof session.subscription === 'string' ? session.subscription : session.subscription?.id
  if (!agencyName || !ownerEmail || !priceId || !customerId || !subscriptionId) return null

  const admin = createAdminClient()

  // The webhook and the return page often arrive together, so either may find the other got here first.
  // A paid signup must never be dropped: anything unexpected throws, and Stripe delivers it again.
  const findAgency = () => admin.from('agencies').select('id').eq('stripe_customer_id', customerId).maybeSingle()
  let agencyId = (await findAgency()).data?.id as string | undefined
  if (!agencyId) {
    const { data: agency, error } = await admin
      .from('agencies')
      .insert({ name: agencyName, stripe_customer_id: customerId })
      .select('id')
      .single()
    // 23505: the other one created it a moment ago.
    if (error && error.code !== '23505') throw new Error(`could not create the agency: ${error.message}`)
    agencyId = agency?.id ?? (await findAgency()).data?.id
    if (!agencyId) throw new Error('could not find the agency that was just created')
  }

  const hasOwner = async () => {
    const { count } = await admin
      .from('agency_users')
      .select('agency_id', { count: 'exact', head: true })
      .eq('agency_id', agencyId)
    return (count ?? 0) > 0
  }
  // Creates the owner's auth user (unconfirmed, invited) so they exist by
  // the time the browser reaches the checkout return page -- that page
  // mints its own fresh sign-in link rather than reusing this one. The DB
  // trigger (migration 0004) reads agency_id out of the invite's metadata
  // to attach them to this agency -- but that trigger only fires on a
  // brand-new auth.users row, so it does nothing for an email that already
  // has an account. That's expected to be unreachable now: signup blocks
  // an already-registered email before payment even starts (see
  // startSignupCheckout) specifically because this app's data model, like
  // most of its queries, assumes one agency per login -- confirmed live
  // that attaching a second agency to an existing login breaks their
  // original one (agency_users.maybeSingle() errors on >1 row). If this
  // still somehow races past that guard, better to leave the agency
  // unattached (an admin can sort it out) than corrupt an existing login.
  if (!(await hasOwner())) {
    const { error } = await admin.auth.admin.generateLink({
      type: 'invite',
      email: ownerEmail,
      options: { data: { agency_id: agencyId, full_name: ownerName } },
    })
    if (error && error.code !== 'email_exists' && !(await hasOwner())) {
      throw new Error(`could not create the owner's login: ${error.message}`)
    }
  }

  // Credit the affiliate whose code was used at checkout. It sits outside the "new agency" branch
  // because the webhook and the return page race, and Stripe retries: whichever run gets here
  // records it, and an agency already credited is left alone. A separate, best-effort write, so
  // referral tracking can never block a paid signup. Dated from when checkout opened, so the first
  // payment (made before the agency existed) still counts toward commission.
  const affiliateCode = session.metadata?.affiliate_code
  if (affiliateCode) {
    try {
      const affiliate = await getAffiliateByCode(affiliateCode)
      if (affiliate) {
        await admin
          .from('agencies')
          .update({
            affiliate_id: affiliate.id,
            referred_at: new Date(session.created * 1000).toISOString(),
            referral_source: 'code',
          })
          .eq('id', agencyId)
          .is('affiliate_id', null)
      }
    } catch {
      // The code also stays on the Stripe subscription's metadata, so an admin can still set the
      // referrer by hand on the agency page.
    }
  }

  const subscription = await stripe.subscriptions.update(subscriptionId, {
    metadata: { agency_id: agencyId, agency_name: agencyName },
  })
  await stripe.customers.update(customerId, { metadata: { agency_id: agencyId, agency_name: agencyName } })
  await upsertSubscriptionFromStripe(subscription)

  const kind: 'managed' | 'credits' = getManagedServiceByPriceId(priceId) ? 'managed' : 'credits'
  return { agencyId, priceId, kind }
}
