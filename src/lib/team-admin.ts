// What a Super Admin needs that used to live only in the old admin area. Everything here reads with
// the server key, so CALL IT ONLY after checking the signed-in person is a Super Admin.

import { createAdminClient } from '@/lib/supabase/admin'
import { isAdmin } from '@/lib/admin-auth'
import { listInvoicesForSubscription, type Txn } from '@/lib/transactions'
import { listLogins } from '@/lib/team-members-data'
import { summarizeAgencies } from '@/lib/agency-overview'
import type { ReadableAnswer } from '@/lib/intake-submissions'

export async function getAgencyOverview() {
  const db = createAdminClient()
  const [agencies, subs, members, admins, logins] = await Promise.all([
    db.from('agencies').select('id, name, archived').order('created_at'),
    db.from('subscriptions').select('agency_id, status, amount_cents, interval, cancel_at_period_end'),
    db.from('agency_users').select('user_id, agency_id'),
    db.from('admins').select('email'),
    listLogins(),
  ])
  if (agencies.error || subs.error) throw new Error('Could not load the agencies.')

  const adminEmails = new Set((admins.data ?? []).map((a) => String(a.email).toLowerCase()))
  const owner = (process.env.SUPERADMIN_EMAIL ?? '').trim().toLowerCase()
  if (owner) adminEmails.add(owner)
  const emailById = new Map(logins.map((u) => [u.id, u.email?.toLowerCase() ?? '']))
  const ownedByAdmin = new Set<string>()
  const seen = new Set<string>()
  for (const m of members.data ?? []) {
    const email = emailById.get(m.user_id)
    if (!email || seen.has(m.agency_id)) continue
    seen.add(m.agency_id)
    if (adminEmails.has(email)) ownedByAdmin.add(m.agency_id)
  }
  return summarizeAgencies(agencies.data ?? [], subs.data ?? [], ownedByAdmin)
}

// An agency login a Super Admin may open or send a link for. Never one of our own team's: a link or
// session for it would let one admin sign in as another, the owner included.
export async function agencyLoginEmail(userId: string): Promise<string | null> {
  const db = createAdminClient()
  const [member, staff, user] = await Promise.all([
    db.from('agency_users').select('user_id').eq('user_id', userId).limit(1),
    db.from('staff').select('user_id').eq('user_id', userId).limit(1),
    db.auth.admin.getUserById(userId),
  ])
  const email = user.data.user?.email
  if (!email || !member.data?.length || staff.data?.length || (await isAdmin(email))) return null
  return email
}

export type AccountService = {
  subscriptionId: string | null
  name: string
  status: string
  cancels: boolean
  periodEnd: string | null
  txns: Txn[]
}

export async function getAccountServices(accountId: string): Promise<AccountService[]> {
  const { data, error } = await createAdminClient()
    .from('subscriptions')
    .select('stripe_subscription_id, product_name, status, cancel_at_period_end, current_period_end')
    .eq('account_id', accountId)
    .order('created_at')
  if (error) throw new Error('Could not load the services for this account.')
  return Promise.all(
    (data ?? []).map(async (s) => ({
      subscriptionId: (s.stripe_subscription_id as string | null) ?? null,
      name: (s.product_name as string | null) ?? '—',
      status: (s.status as string | null) ?? 'none',
      cancels: !!s.cancel_at_period_end,
      periodEnd: (s.current_period_end as string | null) ?? null,
      txns: s.stripe_subscription_id ? await listInvoicesForSubscription(s.stripe_subscription_id as string) : [],
    }))
  )
}

export type PendingIntake = {
  id: string
  kind: string
  createdAt: string
  agency: string
  account: string
  answers: ReadableAnswer[]
}

export async function listPendingIntake(): Promise<PendingIntake[]> {
  const { data, error } = await createAdminClient()
    .from('intake_submissions')
    .select('id, created_at, kind, raw_data, agencies(name), accounts(name)')
    .eq('status', 'pending')
    .order('created_at', { ascending: false })
  if (error) throw new Error('Could not load the unfinished submissions.')
  return (data ?? []).map((r) => ({
    id: r.id as string,
    kind: r.kind as string,
    createdAt: r.created_at as string,
    agency: (r.agencies as { name?: string } | null)?.name ?? '—',
    account: (r.accounts as { name?: string } | null)?.name ?? '—',
    answers: (r.raw_data as { readable?: ReadableAnswer[] } | null)?.readable ?? [],
  }))
}

export async function countPendingIntake(): Promise<number> {
  const { count } = await createAdminClient().from('intake_submissions').select('id', { count: 'exact', head: true }).eq('status', 'pending')
  return count ?? 0
}
