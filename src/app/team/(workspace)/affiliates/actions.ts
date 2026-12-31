'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { getTeamContext } from '@/lib/team-auth'
import { createAdminClient } from '@/lib/supabase/admin'
import { buildStatement, getAffiliateById, listStoredStatements, loadCommissionData, monthKey } from '@/lib/affiliates'
import { readAffiliateForm } from '@/lib/affiliate-form'

type Result = { ok: true; message: string } | { ok: false; error: string }

async function requireAdmin() {
  const ctx = await getTeamContext()
  if (ctx?.role !== 'admin') redirect('/team')
  return ctx
}

const refresh = () => revalidatePath('/team', 'layout')

export async function createAffiliate(form: FormData): Promise<Result & { id?: string }> {
  await requireAdmin()
  const read = readAffiliateForm(form)
  if (!read.ok) return read
  const { data, error } = await createAdminClient().from('affiliates').insert(read.row).select('id').single()
  if (error || !data) {
    return { ok: false, error: error?.code === '23505' ? `The code ${read.row.code} is already in use.` : 'Could not add the affiliate.' }
  }
  refresh()
  return { ok: true, message: 'Affiliate added', id: data.id as string }
}

// The commission terms are deliberately not editable: changing them would rewrite months already paid.
export async function updateAffiliate(form: FormData): Promise<Result> {
  await requireAdmin()
  const id = String(form.get('id') ?? '')
  const name = String(form.get('name') ?? '').trim()
  if (!name) return { ok: false, error: 'Enter the affiliate’s name.' }
  const { error } = await createAdminClient()
    .from('affiliates')
    .update({
      name,
      contact_email: String(form.get('contact_email') ?? '').trim() || null,
      notes: String(form.get('notes') ?? '').trim() || null,
      active: form.get('active') === 'on',
    })
    .eq('id', id)
  if (error) return { ok: false, error: 'Could not save.' }
  refresh()
  return { ok: true, message: 'Saved' }
}

// Freezes one completed month. The amounts are worked out again here from Stripe; the form only says which month.
export async function markStatementPaid(form: FormData): Promise<Result> {
  const ctx = await requireAdmin()
  const affiliateId = String(form.get('affiliate_id') ?? '')
  const period = String(form.get('period') ?? '')
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(period) || period >= monthKey(new Date())) {
    return { ok: false, error: 'Only a month that has ended can be marked paid.' }
  }
  const affiliate = await getAffiliateById(affiliateId)
  if (!affiliate) return { ok: false, error: 'That affiliate no longer exists.' }
  const stored = await listStoredStatements(affiliateId)
  if (stored.some((s) => s.period === period)) return { ok: false, error: 'That month is already marked paid.' }

  const data = await loadCommissionData(affiliate)
  if (data.incomplete) return { ok: false, error: 'Stripe could not be read completely, so nothing was saved. Try again.' }
  const st = buildStatement(data, period, stored)
  const { error } = await createAdminClient().from('affiliate_statements').insert({
    affiliate_id: affiliateId,
    period,
    commission_cents: st.commissionCents,
    adjustments_cents: st.adjustmentsCents,
    total_cents: st.totalCents,
    lines: st.lines,
    adjustments: st.adjustments,
    payment_reference: String(form.get('reference') ?? '').trim() || null,
    paid_by: ctx.email,
  })
  if (error) return { ok: false, error: 'Could not save the statement.' }
  refresh()
  return { ok: true, message: 'Marked as paid' }
}

// Which affiliate referred an agency, for introductions that signed up without the code.
export async function setReferrer(form: FormData): Promise<Result> {
  await requireAdmin()
  const agencyId = String(form.get('agency_id') ?? '')
  const affiliateId = String(form.get('affiliate_id') ?? '')
  const day = String(form.get('referred_on') ?? '')
  let values: { affiliate_id: string | null; referred_at: string | null; referral_source: 'manual' | null } = {
    affiliate_id: null, referred_at: null, referral_source: null,
  }
  if (affiliateId) {
    // Noon UTC so it lands on that calendar day in New York.
    const at = new Date(`${day}T12:00:00Z`)
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || Number.isNaN(at.getTime())) return { ok: false, error: 'Pick the date fees count from.' }
    if (!(await getAffiliateById(affiliateId))) return { ok: false, error: 'That affiliate no longer exists.' }
    values = { affiliate_id: affiliateId, referred_at: at.toISOString(), referral_source: 'manual' }
  }
  const { error } = await createAdminClient().from('agencies').update(values).eq('id', agencyId)
  if (error) return { ok: false, error: 'Could not save the referrer.' }
  refresh()
  return { ok: true, message: 'Referrer saved' }
}
