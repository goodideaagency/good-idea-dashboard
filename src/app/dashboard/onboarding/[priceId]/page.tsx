import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { getClientForm } from '@/lib/forms-data'
import { getManagedServiceByPriceId } from '@/lib/service-catalog'
import { getFormDraft } from '@/lib/form-drafts'
import { FormRenderer } from '@/components/form-renderer'
import { UnsavedFormGuard } from '@/components/unsaved-form-guard'
import { DraftAutosave } from '@/components/draft-autosave'
import { DraftRestoredBanner } from '@/components/draft-restored-banner'
import { SubmitButton } from '@/components/submit-button'
import { submitManagedServiceIntake } from './actions'
import { PageFrame } from '@/components/page-frame'
import { FORM_SUBMIT } from '@/lib/form-styles'

// Lands here right after a successful Stripe Checkout for a managed/recurring
// service -- the in-platform intake form, same Custom-Field-driven pattern as
// one-time services, except the account is already fixed (payment already
// happened for it) so there's no client picker here.
export default async function ManagedServiceOnboardingPage({
  params,
  searchParams,
}: {
  params: Promise<{ priceId: string }>
  searchParams: Promise<{ account_id?: string; error?: string }>
}) {
  const { priceId } = await params
  const { account_id, error } = await searchParams
  const service = getManagedServiceByPriceId(priceId)
  if (!service || !account_id) redirect('/dashboard')

  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) redirect('/login')

  // RLS ensures this only returns the account if it belongs to the caller's agency.
  const { data: account } = await supabase
    .from('accounts')
    .select('id, name')
    .eq('id', account_id)
    .maybeSingle<{ id: string; name: string }>()
  if (!account) redirect('/dashboard')

  const draftContext = { price_id: priceId }
  const draft = await getFormDraft({ userId: user.id, kind: 'managed_service_intake', context: draftContext })
  const blocks = await getClientForm(service)

  return (
    <PageFrame narrow title={`Set up ${service.label}`} crumbs={[{ label: 'Services', href: '/dashboard/request' }]}>
      <p className="mt-1 text-sm text-gray-500">
        Payment received for <span className="font-medium text-gray-700">{account.name}</span> --
        a few quick questions to get this started.
      </p>

      <div className="mt-6">
        {error && <p className="mb-4 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
        {draft && (
          <DraftRestoredBanner
            kind="managed_service_intake"
            context={draftContext}
            updatedAt={draft.updatedAt}
          />
        )}

        <form id="onboarding-form" action={submitManagedServiceIntake} className="space-y-4">
          {blocks.length > 0 && <UnsavedFormGuard formId="onboarding-form" />}
          <input type="hidden" name="price_id" value={priceId} />
          <input type="hidden" name="account_id" value={account.id} />

          <FormRenderer blocks={blocks} defaultValues={draft?.formEntries}>
            {blocks.length === 0 && (
              <p className="text-sm text-gray-500">
                No setup questions yet for this service -- we&apos;ll follow up shortly to get
                started.
              </p>
            )}
            {blocks.length > 0 && (
              <DraftAutosave formId="onboarding-form" kind="managed_service_intake" context={draftContext} />
            )}

            <div className="flex justify-end pt-4">
              <SubmitButton
                pendingText="Finishing…"
                className={FORM_SUBMIT}
              >
                Finish setup
              </SubmitButton>
            </div>
          </FormRenderer>
        </form>
      </div>
    </PageFrame>
  )
}
