'use server'

// The Super Admin's agency jobs. Each action checks for itself who is asking, since a server action
// can be called without its page.

import { randomUUID } from 'crypto'
import { cookies, headers } from 'next/headers'
import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { getTeamContext } from '@/lib/team-auth'
import { agencyLoginEmail } from '@/lib/team-admin'
import * as billing from '@/lib/admin-billing'
import { setSubscriptionCancelation } from '@/lib/subscriptions'
import { IMPERSONATION_COOKIE } from '@/lib/impersonation'

export type LinkResult = { ok: true; link: string; email: string } | { ok: false; error: string }
const DENIED = { ok: false as const, error: 'Only a Super Admin can do that.' }
const isId = (v: string) => /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(v)
const text = (f: FormData, k: string) => String(f.get(k) ?? '').trim()

async function superAdmin() {
  const ctx = await getTeamContext()
  return ctx && ctx.role === 'admin' ? ctx : null
}

async function signInLink(tokenHash: string, type: 'invite' | 'recovery') {
  const origin = (await headers()).get('origin') ?? process.env.NEXT_PUBLIC_SITE_URL ?? 'http://localhost:3000'
  return `${origin}/auth/confirm?token_hash=${encodeURIComponent(tokenHash)}&type=${type}&next=/set-password`
}

function refresh() {
  revalidatePath('/team', 'layout')
  revalidatePath('/dashboard', 'layout')
  revalidatePath('/admin', 'layout')
}

// Creates the agency and its owner's login, and hands back a one-time link to send them.
export async function createAgency(formData: FormData): Promise<LinkResult> {
  if (!(await superAdmin())) return DENIED
  const name = text(formData, 'name')
  const email = text(formData, 'email').toLowerCase()
  if (!name || !email.includes('@')) return { ok: false, error: 'Enter an agency name and a valid owner email.' }

  const db = createAdminClient()
  const { data: agency, error } = await db.from('agencies').insert({ name }).select('id').single()
  if (error || !agency) return { ok: false, error: error?.message ?? 'Could not create the agency.' }

  // The database attaches the new login to this agency from the agency_id below.
  const { data, error: linkError } = await db.auth.admin.generateLink({ type: 'invite', email, options: { data: { agency_id: agency.id } } })
  const token = data?.properties?.hashed_token
  if (linkError || !token) {
    await db.from('agencies').delete().eq('id', agency.id)
    return { ok: false, error: linkError?.message ?? 'Could not create the owner login.' }
  }
  refresh()
  return { ok: true, link: await signInLink(token, 'invite'), email }
}

export async function makeLoginLink(userId: string): Promise<LinkResult> {
  if (!(await superAdmin())) return DENIED
  const email = isId(userId) ? await agencyLoginEmail(userId) : null
  if (!email) return { ok: false, error: 'Could not find that agency login.' }
  const { data, error } = await createAdminClient().auth.admin.generateLink({ type: 'recovery', email })
  const token = data?.properties?.hashed_token
  if (error || !token) return { ok: false, error: error?.message ?? 'Could not make a login link.' }
  return { ok: true, link: await signInLink(token, 'recovery'), email }
}

// Signs the Super Admin in as an agency login, exactly what that person would see. The cookie holds
// only a random token; who to sign back in as stays on the server.
export async function viewAsAgency(formData: FormData) {
  const ctx = await superAdmin()
  if (!ctx) redirect('/team')
  const userId = text(formData, 'user_id')
  const email = isId(userId) ? await agencyLoginEmail(userId) : null
  if (!email) redirect('/team/agencies')

  const db = createAdminClient()
  const token = randomUUID()
  await db.from('admin_impersonation_sessions').insert({ token, admin_email: ctx.email, expires_at: new Date(Date.now() + 3600_000).toISOString() })
  ;(await cookies()).set(IMPERSONATION_COOKIE, token, { httpOnly: true, secure: true, sameSite: 'lax', path: '/', maxAge: 3600 })

  const { data: link, error } = await db.auth.admin.generateLink({ type: 'magiclink', email })
  if (error || !link) redirect('/team/agencies')
  const supabase = await createClient()
  const { error: verifyError } = await supabase.auth.verifyOtp({ type: 'magiclink', token_hash: link.properties.hashed_token })
  if (verifyError) redirect('/team/agencies')
  redirect('/dashboard')
}

export async function grantCredits(formData: FormData): Promise<billing.Result> {
  const ctx = await superAdmin()
  if (!ctx) return DENIED
  const agencyId = text(formData, 'agency_id')
  if (!isId(agencyId)) return { ok: false, error: 'Agency not found.' }
  const result = await billing.grantCredits({
    agencyId,
    amount: Number(text(formData, 'amount')),
    neverExpires: text(formData, 'expires') === 'never',
    invoiceId: text(formData, 'invoice_id'),
    note: text(formData, 'note'),
    createdBy: ctx.email,
  })
  if (result.ok) refresh()
  return result
}

export async function attachSubscription(formData: FormData): Promise<billing.Result> {
  if (!(await superAdmin())) return DENIED
  const agencyId = text(formData, 'agency_id')
  if (!isId(agencyId)) return { ok: false, error: 'Agency not found.' }
  const result = await billing.attachSubscription({
    agencyId,
    subscriptionId: text(formData, 'subscription_id'),
    accountId: isId(text(formData, 'account_id')) ? text(formData, 'account_id') : '',
    name: text(formData, 'name'),
    website: text(formData, 'website'),
  })
  refresh()
  return result
}

export async function syncAmounts(): Promise<billing.Result> {
  if (!(await superAdmin())) return DENIED
  const result = await billing.syncSubscriptionAmounts()
  refresh()
  return result
}

export async function backfillMetadata(): Promise<billing.Result> {
  if (!(await superAdmin())) return DENIED
  return billing.backfillSubscriptionMetadata()
}

// Cancel at the end of the period, or keep it after all. Only for a subscription on this account.
export async function changeSubscription(accountId: string, subscriptionId: string, cancel: boolean): Promise<billing.Result> {
  if (!(await superAdmin())) return DENIED
  if (!isId(accountId)) return { ok: false, error: 'Account not found.' }
  const { data } = await createAdminClient().from('subscriptions').select('id').eq('account_id', accountId).eq('stripe_subscription_id', subscriptionId).limit(1)
  if (!data?.length) return { ok: false, error: 'That subscription is not on this account.' }
  try {
    await setSubscriptionCancelation(subscriptionId, cancel)
  } catch {
    return { ok: false, error: 'Stripe did not accept that change.' }
  }
  refresh()
  return { ok: true, message: cancel ? 'Set to cancel' : 'Subscription kept' }
}

// Permanent. Its projects, comments and files go with it; a subscription is unlinked, never canceled.
export async function deleteAccount(accountId: string): Promise<billing.Result> {
  if (!(await superAdmin())) return DENIED
  if (!isId(accountId)) return { ok: false, error: 'Account not found.' }
  const db = createAdminClient()
  const { data: account } = await db.from('accounts').select('agency_id').eq('id', accountId).maybeSingle()
  if (!account) return { ok: false, error: 'Account not found.' }
  const { error } = await db.from('accounts').delete().eq('id', accountId)
  if (error) return { ok: false, error: 'Could not delete the account.' }
  refresh()
  redirect(`/team/agencies/${account.agency_id}`)
}

export async function dismissIntake(id: string): Promise<billing.Result> {
  if (!(await superAdmin())) return DENIED
  if (!isId(id)) return { ok: false, error: 'Not found.' }
  const { error } = await createAdminClient().from('intake_submissions').update({ status: 'dismissed' }).eq('id', id)
  if (error) return { ok: false, error: 'That did not save.' }
  refresh()
  return { ok: true, message: 'Dismissed' }
}
