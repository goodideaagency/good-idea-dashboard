import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { getClientForm } from '@/lib/forms-data'
import { getPaidProjectByKey } from '@/lib/service-catalog'
import { getPaidProject } from '@/lib/paid-projects'
import { getFormDraft } from '@/lib/form-drafts'
import { FormRenderer } from '@/components/form-renderer'
import { UnsavedFormGuard } from '@/components/unsaved-form-guard'
import { DraftAutosave } from '@/components/draft-autosave'
import { DraftRestoredBanner } from '@/components/draft-restored-banner'
import { SubmitButton } from '@/components/submit-button'
import { submitPaidProject } from './actions'
import { PageFrame } from '@/components/page-frame'
import { FORM_SUBMIT } from '@/lib/form-styles'

export default async function PaidProjectSetupPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>
  searchParams: Promise<{ error?: string }>
}) {
  const { id } = await params
  const { error } = await searchParams

  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) redirect('/login')

  const row = await getPaidProject(id)
  if (!row) redirect('/dashboard')

  // RLS ensures this only returns the account if it belongs to the caller's agency.
  const { data: account } = await supabase
    .from('accounts')
    .select('id, name')
    .eq('id', row.account_id)
    .maybeSingle<{ id: string; name: string }>()
  if (!account) redirect('/dashboard')

  if (row.status === 'submitted') {
    redirect(row.clickup_client_task_id ? `/dashboard/projects/${row.clickup_client_task_id}` : '/dashboard')
  }

  const project = getPaidProjectByKey(row.project_key)
  if (!project) redirect('/dashboard')

  const draftContext = { paid_project_id: row.id }
  const draft = await getFormDraft({ userId: user.id, kind: 'service_request', context: draftContext })
  const blocks = await getClientForm(project)

  return (
    <PageFrame narrow title={`Set up ${project.label}`} crumbs={[{ label: 'Services', href: '/dashboard/request' }]}>
      <p className="mt-1 text-sm text-gray-500">
        Payment received for <span className="font-medium text-gray-700">{account.name}</span> --
        a few quick questions to get this started.
      </p>

      <div className="mt-6">
        {error && <p className="mb-4 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
        {draft && (
          <DraftRestoredBanner kind="service_request" context={draftContext} updatedAt={draft.updatedAt} />
        )}

        <form id="paid-project-form" action={submitPaidProject} className="space-y-4">
          {blocks.length > 0 && <UnsavedFormGuard formId="paid-project-form" />}
          <input type="hidden" name="paid_project_id" value={row.id} />
          <input type="hidden" name="account_id" value={account.id} />

          <FormRenderer blocks={blocks} defaultValues={draft?.formEntries}>
            {blocks.length > 0 && (
              <DraftAutosave formId="paid-project-form" kind="service_request" context={draftContext} />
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
