'use server'

import { headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { stripe } from '@/lib/stripe'
import { listSignupPlans } from '@/lib/plans'
import { createAdminClient } from '@/lib/supabase/admin'
import { ensureIntroCoupon, getAffiliateByCode, normalizeCode, type Affiliate, hasIntroDiscount } from '@/lib/affiliates'

// Starts a signup Checkout Session -- no Supabase user or agency exists yet.
// Everything (agency, subscription, owner login) gets
// created from the successful payment (see lib/signup.ts), not before it.
export async function startSignupCheckout(formData: FormData) {
  const priceId = String(formData.get('price_id') || '').trim()
  const agencyName = String(formData.get('agency_name') || '').trim()
  const ownerName = String(formData.get('owner_name') || '').trim()
  const ownerEmail = String(formData.get('owner_email') || '')
    .trim()
    .toLowerCase()

  const referralCode = normalizeCode(formData.get('referral_code'))

  // Keep the typed code in the URL when bouncing back to the form, so a
  // validation error never makes someone retype it.
  const back = (q: string): never =>
    redirect(`/signup/${priceId}?` + q + (referralCode ? `&ref=${encodeURIComponent(referralCode)}` : ''))

  if (!agencyName) back('error=' + encodeURIComponent('Enter your agency name.'))
  if (!ownerName) back('error=' + encodeURIComponent('Enter your name.'))
  if (!ownerEmail || !ownerEmail.includes('@')) {
    back('error=' + encodeURIComponent('Enter a valid email.'))
  }

  // Block this up front, before any payment happens -- our data model
  // (like most of the app's queries) assumes one agency per login, so
  // letting checkout succeed for an email that already has an account
  // would leave the new agency created but unreachable (confirmed live:
  // the invite that's supposed to attach it 422s since the user already
  // exists, and attaching it a different way instead broke that person's
  // EXISTING agency by giving them two memberships at once).
  const admin = createAdminClient()
  const { data: emailTaken } = await admin.rpc('email_has_account', { p_email: ownerEmail })
  if (emailTaken) {
    back(
      'error=' +
        encodeURIComponent('An account with this email already exists. Log in and add this plan from your dashboard instead.')
    )
  }

  // Never trust the price id from the client -- only plans we actually offer
  // at signup (and know how to route post-payment) are valid here.
  const plans = await listSignupPlans()
  const plan = plans.find((p) => p.id === priceId)
  if (!plan) redirect('/signup')

  // A code the person typed that we don't recognise is an error, not
  // something to ignore: they'd expect the intro rate and quietly not
  // getting it is worse than being told up front.
  let affiliate: Affiliate | null = null
  if (referralCode) {
    affiliate = await getAffiliateByCode(referralCode, { onlyActive: true })
    if (!affiliate) {
      back('error=' + encodeURIComponent("That referral code isn't valid. Check it, or clear the field to continue without one."))
    }
  }

  // Intro rate: a Stripe coupon limited to this plan's own product, so it only
  // ever discounts the base management rate (never credit plans or add-ons).
  let couponId: string | null = null
  if (affiliate && plan.kind === 'managed' && hasIntroDiscount(affiliate)) {
    try {
      couponId = await ensureIntroCoupon(affiliate, plan.productId)
    } catch {
      back('error=' + encodeURIComponent("We couldn't apply that referral code right now. Please try again in a moment."))
    }
  }

  const origin =
    (await headers()).get('origin') ?? process.env.NEXT_PUBLIC_SITE_URL ?? 'http://localhost:3000'

  const metadata = {
    signup: 'true',
    price_id: priceId,
    agency_name: agencyName,
    owner_name: ownerName,
    owner_email: ownerEmail,
    // Read back by provisionSignupAgency to attribute the new agency.
    ...(affiliate ? { affiliate_code: affiliate.code } : {}),
  }

  const session = await stripe.checkout.sessions.create({
    mode: 'subscription',
    customer_email: ownerEmail,
    line_items: [{ price: priceId, quantity: 1 }],
    subscription_data: { metadata },
    metadata,
    success_url: `${origin}/signup/return?session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${origin}/signup/${priceId}${referralCode ? `?ref=${encodeURIComponent(referralCode)}` : ''}`,
    // Stripe won't take both a preset discount and a promo-code box. The
    // agreement says the intro rate can't be combined with other promotions,
    // so a referral discount replaces the promo-code field.
    ...(couponId ? { discounts: [{ coupon: couponId }] } : { allow_promotion_codes: true }),
  })

  if (session.url) redirect(session.url)
  redirect('/signup')
}
