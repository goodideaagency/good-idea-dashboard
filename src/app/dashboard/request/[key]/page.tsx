import Link from 'next/link'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { getClientForm } from '@/lib/forms-data'
import { questionCount } from '@/lib/forms'
import { getServiceByKey } from '@/lib/service-catalog'
import { getAgencyCreditBalance } from '@/lib/credits'
import { getFormDraft } from '@/lib/form-drafts'
import { FormRenderer } from '@/components/form-renderer'
import { UnsavedFormGuard } from '@/components/unsaved-form-guard'
import { DraftAutosave } from '@/components/draft-autosave'
import { DraftRestoredBanner } from '@/components/draft-restored-banner'
import { SubmitButton } from '@/components/submit-button'
import { submitServiceRequest } from './actions'
import { PageFrame } from '@/components/page-frame'
import { FORM_FILE, FORM_INPUT, FORM_LABEL, FORM_SUBMIT } from '@/lib/form-styles'

export default async function RequestServiceFormPage({
  params,
  searchParams,
}: {
  params: Promise<{ key: string }>
  searchParams: Promise<{ error?: string; account_id?: string }>
}) {
  const { key } = await params
  const { error, account_id: preselectedAccountId } = await searchParams
  const service = getServiceByKey(key)
  if (!service) redirect('/dashboard/request')
  const newClientHref = `/dashboard/clients/new?next=${encodeURIComponent(`/dashboard/request/${key}`)}`

  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) redirect('/login')

  const { data: membership } = await supabase
    .from('agency_users')
    .select('agency_id')
    .eq('user_id', user.id)
    .maybeSingle()

  const draftContext = { service_key: key }
  const [{ data: accounts }, balance, draft] = await Promise.all([
    supabase.from('accounts').select('id, name').eq('archived', false).order('name'),
    membership?.agency_id ? getAgencyCreditBalance(membership.agency_id as string) : Promise.resolve(0),
    getFormDraft({ userId: user.id, kind: 'service_request', context: draftContext }),
  ])
  const profiles = accounts ?? []
  // The published form for this service, or the questions built into the code.
  const blocks = await getClientForm(service)
  // Services without dedicated intake questions fall back to a plain
  // description + file upload instead of a blank form.
  const genericIntake = questionCount(blocks) === 0
  const ownUpload = blocks.some((b) => b.t === 'file')
  const canAfford = balance >= service.baseCreditCost

  return (
    <PageFrame narrow title={service.label} crumbs={[{ label: 'Services', href: '/dashboard/request' }]}>

      <p className="mt-2 text-sm text-gray-500">
        Costs <span className="font-semibold text-gray-900">{service.baseCreditCost} credits</span> — you
        have {balance}.{' '}
        <Link href="/dashboard/credits" className="underline underline-offset-2">
          Manage credits
        </Link>
      </p>

      <div className="mt-6">
        {error && <p className="mb-4 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
        {draft && (
          <DraftRestoredBanner kind="service_request" context={draftContext} updatedAt={draft.updatedAt} />
        )}
        {!canAfford && (
          <p className="mb-4 bg-amber-50 px-3 py-2 text-sm text-amber-800">
            You don&apos;t have enough credits for this service yet.{' '}
            <Link href="/dashboard/credits" className="underline underline-offset-2">
              Buy more credits
            </Link>
            .
          </p>
        )}

        {profiles.length === 0 ? (
          <p className="text-sm text-gray-500">
            You don&apos;t have any account profiles yet.{' '}
            <Link href={newClientHref} className="underline underline-offset-2">
              Create one first.
            </Link>
          </p>
        ) : (
          <form
            id="request-form"
            action={submitServiceRequest}
            encType="multipart/form-data"
            className="space-y-5"
          >
            <UnsavedFormGuard formId="request-form" />
            <input type="hidden" name="service_key" value={service.key} />

            <div>
              <label className={FORM_LABEL} htmlFor="account_id">
                Which account is this for?<span className="ml-1 text-[#d9453b]" aria-hidden>*</span>
              </label>
              <select
                id="account_id"
                name="account_id"
                required
                defaultValue={
                  typeof draft?.formEntries.account_id === 'string' &&
                  profiles.some((a) => a.id === draft.formEntries.account_id)
                    ? draft.formEntries.account_id
                    : preselectedAccountId && profiles.some((a) => a.id === preselectedAccountId)
                      ? preselectedAccountId
                      : profiles[0].id
                }
                className={FORM_INPUT}
              >
                {profiles.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
              <p className="mt-1 text-xs text-gray-400">
                Don&apos;t see them?{' '}
                <Link href={newClientHref} className="underline underline-offset-2">
                  Create a new account profile
                </Link>
                .
              </p>
            </div>

            <FormRenderer blocks={blocks} defaultValues={draft?.formEntries}>
              {!genericIntake && !ownUpload && (
                <div>
                  <label className={FORM_LABEL} htmlFor="attachment">
                    Attach a brief or file
                  </label>
                  <input id="attachment" name="attachment" type="file" className={FORM_FILE} />
                </div>
              )}

              {genericIntake && (
                <>
                  <div>
                    <label className={FORM_LABEL} htmlFor="description">
                      Describe the work<span className="ml-1 text-[#d9453b]" aria-hidden>*</span>
                    </label>
                    <textarea
                      id="description"
                      name="description"
                      rows={4}
                      required
                      defaultValue={
                        typeof draft?.formEntries.description === 'string' ? draft.formEntries.description : undefined
                      }
                      className={FORM_INPUT}
                      placeholder="What do you need for this request?"
                    />
                  </div>
                  <div>
                    <label className={FORM_LABEL} htmlFor="attachment">
                      Attach a file
                    </label>
                    <input id="attachment" name="attachment" type="file" className={FORM_FILE} />
                  </div>
                </>
              )}

              <DraftAutosave formId="request-form" kind="service_request" context={draftContext} />

              <div className="flex justify-end pt-4">
                <SubmitButton
                  disabled={!canAfford}
                  pendingText="Submitting…"
                  className={FORM_SUBMIT}
                >
                  Start This Service
                </SubmitButton>
              </div>
            </FormRenderer>
          </form>
        )}
      </div>
    </PageFrame>
  )
}
