import type Stripe from 'stripe'
import { stripe } from '@/lib/stripe'
import { createAdminClient } from '@/lib/supabase/admin'
import { PAID_PROJECTS, type PaidProjectDef } from '@/lib/service-catalog'

export type PaidProjectOffer = { project: PaidProjectDef; name: string; amount: number }

export type PaidProjectRow = {
  id: string
  agency_id: string
  account_id: string
  project_key: string
  amount_cents: number
  status: 'paid' | 'submitting' | 'submitted'
  clickup_client_task_id: string | null
}

const COLUMNS = 'id, agency_id, account_id, project_key, amount_cents, status, clickup_client_task_id'

// How long a submission may hold a row before another attempt can take it
// over (only matters if the server died part way through).
const CLAIM_EXPIRES_MS = 5 * 60 * 1000

// The same opt-in rule the plan picker uses (see listPlansForAgency).
export function isOfferedTo(metadata: Record<string, string> | null | undefined, agencyName: string): boolean {
  if (metadata?.billing_visible === 'true') return true
  const agencyKey = agencyName.trim().toLowerCase()
  return (metadata?.billing_agency ?? '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean)
    .includes(agencyKey)
}

// The project's price and name, only if this agency is allowed to buy it.
export async function getPaidProjectOffer(
  project: PaidProjectDef,
  agencyName: string
): Promise<PaidProjectOffer | null> {
  try {
    const price = await stripe.prices.retrieve(project.priceId, { expand: ['product'] })
    const product = price.product as Stripe.Product
    if (!price.active || price.type !== 'one_time' || !product.active) return null
    if (!isOfferedTo(product.metadata, agencyName)) return null
    return { project, name: product.name, amount: price.unit_amount ?? 0 }
  } catch {
    return null
  }
}

export async function listPaidProjectOffers(agencyName: string): Promise<PaidProjectOffer[]> {
  const offers = await Promise.all(PAID_PROJECTS.map((p) => getPaidProjectOffer(p, agencyName)))
  return offers.filter((o): o is PaidProjectOffer => o !== null)
}

// Records a finished, paid checkout. Called by both the Stripe webhook and the
// return page; whichever runs second finds the row already there. Returns null
// for a session that is not a paid project.
export async function recordPaidProject(session: Stripe.Checkout.Session): Promise<PaidProjectRow | null> {
  const meta = session.metadata ?? {}
  if (session.mode !== 'payment' || !meta.paid_project) return null
  if (session.status !== 'complete') return null
  // 'no_payment_required' is a 100%-off promotion code.
  if (session.payment_status !== 'paid' && session.payment_status !== 'no_payment_required') return null

  const admin = createAdminClient()
  const { error } = await admin.from('paid_projects').upsert(
    {
      agency_id: meta.agency_id,
      account_id: meta.account_id,
      project_key: meta.paid_project,
      stripe_price_id: meta.price_id,
      stripe_session_id: session.id,
      amount_cents: session.amount_total ?? 0,
    },
    { onConflict: 'stripe_session_id', ignoreDuplicates: true }
  )
  // Loud on purpose: the webhook must fail so Stripe tries again.
  if (error) throw new Error(`Could not record paid project: ${error.message}`)

  const { data } = await admin
    .from('paid_projects')
    .select(COLUMNS)
    .eq('stripe_session_id', session.id)
    .maybeSingle<PaidProjectRow>()
  return data
}

export async function getPaidProject(id: string): Promise<PaidProjectRow | null> {
  const admin = createAdminClient()
  const { data } = await admin.from('paid_projects').select(COLUMNS).eq('id', id).maybeSingle<PaidProjectRow>()
  return data
}

// Takes the row for submission. False if it was already submitted or another
// submission is in progress, so a double click can't create two projects.
export async function claimPaidProject(id: string): Promise<boolean> {
  const admin = createAdminClient()
  const now = new Date()
  const expired = new Date(now.getTime() - CLAIM_EXPIRES_MS).toISOString()
  const { data } = await admin
    .from('paid_projects')
    .update({ status: 'submitting', claimed_at: now.toISOString() })
    .eq('id', id)
    .or(`status.eq.paid,and(status.eq.submitting,claimed_at.lt.${expired})`)
    .select('id')
  return (data ?? []).length === 1
}

export async function releasePaidProject(id: string): Promise<void> {
  const admin = createAdminClient()
  await admin.from('paid_projects').update({ status: 'paid', claimed_at: null }).eq('id', id)
}

export async function completePaidProject(
  id: string,
  taskIds: { internalTaskId: string; clientTaskId: string }
): Promise<void> {
  const admin = createAdminClient()
  await admin
    .from('paid_projects')
    .update({
      status: 'submitted',
      clickup_task_id: taskIds.internalTaskId,
      clickup_client_task_id: taskIds.clientTaskId,
      submitted_at: new Date().toISOString(),
    })
    .eq('id', id)
}
