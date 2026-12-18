'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { isAdmin } from '@/lib/admin-auth'
import { setSubscriptionCancelation } from '@/lib/subscriptions'

// Admin-side cancel / restart for any agency's subscription.
export async function updateSubscriptionStateAdmin(formData: FormData) {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!(await isAdmin(user?.email))) redirect('/dashboard')

  const subscriptionId = String(formData.get('subscription_id') || '').trim()
  const accountId = String(formData.get('account_id') || '').trim()
  const intent = String(formData.get('intent') || '').trim()
  if (!subscriptionId) redirect('/admin')

  await setSubscriptionCancelation(subscriptionId, intent === 'cancel')
  if (accountId) revalidatePath(`/admin/accounts/${accountId}`)
}

// Permanently deletes a client profile -- for leftover build/migration
// artifacts that never represented a real client relationship (e.g. an
// account created directly against Stripe/ClickUp during early
// development). Any subscription still pointed at this account -- credit
// plans especially, which aren't really "for" one client -- is only
// unlinked (account_id -> null via the FK's on delete set null), never
// canceled: deleting a client profile must never silently stop billing or
// drop credits out from under the agency. Its projects, comments and files go with it.
export async function deleteAccount(formData: FormData) {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!(await isAdmin(user?.email))) redirect('/dashboard')

  const accountId = String(formData.get('account_id') || '').trim()
  if (!accountId) redirect('/admin')

  const admin = createAdminClient()
  const { data: account } = await admin
    .from('accounts')
    .select('agency_id')
    .eq('id', accountId)
    .maybeSingle()
  if (!account) redirect('/admin')

  await admin.from('accounts').delete().eq('id', accountId)

  revalidatePath(`/admin/agencies/${account.agency_id}`)
  redirect(`/admin/agencies/${account.agency_id}`)
}
