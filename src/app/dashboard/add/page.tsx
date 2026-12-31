import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { listPlansForAgency } from '@/lib/plans'
import { AddServiceForm } from '@/components/add-service-form'
import { addServiceAndCheckout } from '../actions'
import { PageFrame } from '@/components/page-frame'
import { FORM_FIXED, FORM_LABEL, FORM_SUBMIT } from '@/lib/form-styles'

export default async function AddAccountPage({
  searchParams,
}: {
  searchParams: Promise<{ plan?: string; error?: string }>
}) {
  const { plan, error } = await searchParams
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) redirect('/login')

  const { data: membership } = await supabase
    .from('agency_users')
    .select('agencies(name)')
    .eq('user_id', user.id)
    .maybeSingle()
  const agencyName = (membership?.agencies as { name?: string } | null)?.name ?? ''

  const [plans, { data: accounts }] = await Promise.all([
    listPlansForAgency(agencyName),
    supabase.from('accounts').select('id, name').eq('archived', false).order('name'),
  ])

  // Agency Credits plans aren't tied to a client -- skip the account picker
  // entirely and go straight to a payment confirmation.
  const creditPlan = plan ? plans.find((p) => p.id === plan && p.creditsPerCycle > 0) : undefined

  return (
    <PageFrame narrow title="Add a service" crumbs={[{ label: 'Services', href: '/dashboard/request' }]}>

      <div className="mt-6">
        {error && <p className="mb-4 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
        {creditPlan ? (
          <form action={addServiceAndCheckout} className="space-y-5">
            <input type="hidden" name="priceId" value={creditPlan.id} />
            <div>
              <p className={FORM_LABEL}>Plan</p>
              <div className={FORM_FIXED}>
                {creditPlan.label} — {creditPlan.creditsPerCycle} credits/cycle
              </div>
            </div>
            <div className="flex justify-end pt-4">
              <button className={FORM_SUBMIT}>Continue to payment</button>
            </div>
          </form>
        ) : (
          <AddServiceForm
            action={addServiceAndCheckout}
            plans={plans}
            accounts={(accounts ?? []).map((a) => ({ id: a.id, name: a.name }))}
            defaultPlanId={plan}
          />
        )}
      </div>
    </PageFrame>
  )
}
