'use server'

import { headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { stripe } from '@/lib/stripe'
import { ensureAgencyStripeCustomer } from '@/lib/subscriptions'
import { getPaidProjectByKey } from '@/lib/service-catalog'
import { getPaidProjectOffer } from '@/lib/paid-projects'

// Sends the buyer to Stripe to pay for a one-off project. The project itself is
// recorded once payment clears (webhook, with the return page as a fallback).
export async function startPaidProjectCheckout(formData: FormData) {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) redirect('/login')

  const project = getPaidProjectByKey(String(formData.get('project_key') || ''))
  const accountId = String(formData.get('account_id') || '').trim()
  if (!project || !accountId) redirect('/dashboard/request')

  const { data: membership } = await supabase
    .from('agency_users')
    .select('agency_id')
    .eq('user_id', user.id)
    .maybeSingle()
  if (!membership) redirect('/dashboard/request')

  const admin = createAdminClient()
  const { data: agency } = await admin
    .from('agencies')
    .select('id, name, stripe_customer_id')
    .eq('id', membership.agency_id)
    .single()
  if (!agency) redirect('/dashboard/request')

  // Checked again here: the buyer's browser is never trusted for who may buy.
  const offer = await getPaidProjectOffer(project, agency.name)
  if (!offer) redirect('/dashboard/request')

  // RLS ensures this only returns the account if it belongs to the caller's agency.
  const { data: account } = await supabase
    .from('accounts')
    .select('id, name, clickup_list_id')
    .eq('id', accountId)
    .maybeSingle<{ id: string; name: string; clickup_list_id: string | null }>()
  // Stop before taking money for a client we could not create the project for.
  if (!account?.clickup_list_id) {
    redirect(
      `/dashboard/paid-project/${project.key}?error=` +
        encodeURIComponent('That account is not connected to a project yet.')
    )
  }

  const customerId = await ensureAgencyStripeCustomer(admin, agency, user.email ?? undefined)
  const origin =
    (await headers()).get('origin') ?? process.env.NEXT_PUBLIC_SITE_URL ?? 'http://localhost:3000'

  const metadata = {
    paid_project: project.key,
    price_id: project.priceId,
    agency_id: agency.id,
    agency_name: agency.name,
    account_id: account.id,
    account_name: account.name,
  }

  const session = await stripe.checkout.sessions.create({
    mode: 'payment',
    customer: customerId,
    line_items: [{ price: project.priceId, quantity: 1 }],
    // Cards only, so payment is settled by the time the buyer comes back.
    payment_method_types: ['card'],
    metadata,
    payment_intent_data: { metadata, description: `${offer.name} - ${account.name}` },
    success_url: `${origin}/dashboard/paid-project/return?session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${origin}/dashboard/paid-project/${project.key}`,
    allow_promotion_codes: true,
  })

  if (session.url) redirect(session.url)
  redirect(`/dashboard/paid-project/${project.key}`)
}
