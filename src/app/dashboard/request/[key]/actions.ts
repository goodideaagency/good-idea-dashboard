'use server'

import { redirect } from 'next/navigation'
import { after } from 'next/server'
import { revalidatePath } from 'next/cache'
import { createClient } from '@/lib/supabase/server'
import { getServiceByKey } from '@/lib/service-catalog'
import { getServiceFields } from '@/lib/service-forms'
import { formatIntakeSummary, formatValue } from '@/lib/intake-summary'
import { getAgencyCreditBalance, spendAgencyCredits } from '@/lib/credits'
import {
  attachIntakeFile,
  createIntakeProject,
  deleteIntakeProject,
  linkServiceRequest,
  parseFieldValue,
} from '@/lib/project-intake'
import {
  recordIntakeSubmission,
  markIntakeSubmissionSynced,
  formDataToPlainObject,
} from '@/lib/intake-submissions'
import { deleteFormDraft } from '@/lib/form-drafts'
import { notifyAdmins, notifyCreditsBlocked, notifyIntakeFailed } from '@/lib/admin-notify'

// Handles a service request: spends the credits and creates the project. The team sees the answers as
// the project's first internal note; the agency sees the project, with no answers or notes.
export async function submitServiceRequest(formData: FormData) {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) redirect('/login')

  const serviceKey = String(formData.get('service_key') || '').trim()
  const accountId = String(formData.get('account_id') || '').trim()
  const service = getServiceByKey(serviceKey)
  if (!service || !accountId) redirect('/dashboard/request')

  const { data: membership } = await supabase
    .from('agency_users')
    .select('agency_id, agencies(name)')
    .eq('user_id', user.id)
    .maybeSingle<{ agency_id: string; agencies: { name: string } | null }>()
  if (!membership) redirect('/dashboard/request')
  const agencyId = membership.agency_id
  const agencyName = membership.agencies?.name ?? ''

  // Row rules ensure this only returns the client if it belongs to the caller's agency.
  const { data: account } = await supabase
    .from('accounts')
    .select('id, name')
    .eq('id', accountId)
    .maybeSingle<{ id: string; name: string }>()
  if (!account) {
    redirect(`/dashboard/request/${serviceKey}?error=` + encodeURIComponent('That client could not be found.'))
  }

  // A cheap up-front check so an obviously insufficient balance never creates a project. The atomic
  // spend below is still the real gate.
  const balance = await getAgencyCreditBalance(agencyId)
  if (balance < service.baseCreditCost) {
    // A sales opening: tell our team an agency wanted this and could not afford it.
    after(() =>
      notifyCreditsBlocked({
        agencyId,
        agencyName,
        clientName: account.name,
        serviceKey,
        serviceTitle: service.label,
        creditsNeeded: service.baseCreditCost,
        creditsAvailable: balance,
        requestedBy: user.email ?? undefined,
      })
    )
    redirect(
      `/dashboard/request/${serviceKey}?error=` +
        encodeURIComponent("You don't have enough credits for this service.")
    )
  }

  // The questions come from our own code, never from the browser, restricted to this service's list.
  const fields = getServiceFields(service.fieldIds)
  const answers = fields
    .filter((f) => f.type !== 'attachment')
    .map((f) => ({ id: f.id, value: parseFieldValue(formData, f) }))
    .filter((a) => a.value !== undefined)

  // Services with no dedicated questions fall back to a free-text description.
  const genericDescription = String(formData.get('description') || '').trim()
  const summary =
    fields.length > 0
      ? formatIntakeSummary(fields, service.sections, answers)
      : genericDescription || '_No description provided._'

  // Saved before anything else happens, so the answers can never be lost -- see lib/intake-submissions.ts.
  const submissionId = await recordIntakeSubmission({
    kind: 'service_request',
    agencyId,
    accountId,
    userId: user.id,
    context: { service_key: serviceKey },
    formEntries: formDataToPlainObject(formData),
    readable:
      fields.length > 0
        ? fields.map((f) => ({
            question: f.name,
            answer: formatValue(f, answers.find((a) => a.id === f.id)?.value),
          }))
        : [{ question: 'Description', answer: genericDescription || '—' }],
  })

  const created = await createIntakeProject({
    agencyId,
    accountId,
    userId: user.id,
    title: service.label,
    serviceKey: service.key,
    clientStatusKey: 'scoping',
    creditCost: service.baseCreditCost,
    summary,
  })
  if (!created.ok) {
    after(() =>
      notifyIntakeFailed({
        submissionId,
        agencyName,
        clientName: account.name,
        serviceTitle: service.label,
        reason: 'The project could not be created for this request. No credits were charged.',
        submittedBy: user.email ?? undefined,
      })
    )
    redirect(
      `/dashboard/request/${serviceKey}?error=` + encodeURIComponent('Could not submit your request. Please try again.')
    )
  }
  const projectId = created.id

  // Claims the credits now that the project exists, tagged with its id (the legacy column name is
  // clickup_task_id; it now holds the project id). Atomic, so it is still the real gate against a race.
  const spent = await spendAgencyCredits(agencyId, service.baseCreditCost, 'service_request', {
    accountId,
    clickupTaskId: projectId,
    note: service.label,
  })
  if (!spent) {
    // A genuine race with the check above: the project exists for a request nobody paid for.
    await deleteIntakeProject(projectId)
    after(() =>
      notifyCreditsBlocked({
        agencyId,
        agencyName,
        clientName: account.name,
        serviceKey,
        serviceTitle: service.label,
        creditsNeeded: service.baseCreditCost,
        creditsAvailable: balance,
        requestedBy: user.email ?? undefined,
      })
    )
    redirect(
      `/dashboard/request/${serviceKey}?error=` +
        encodeURIComponent("You don't have enough credits for this service.")
    )
  }
  // The sidebar balance lives in the shared dashboard layout, so refresh it now.
  revalidatePath('/dashboard', 'layout')

  await linkServiceRequest({
    agencyId,
    accountId,
    projectId,
    serviceKey: service.key,
    baseCreditCost: service.baseCreditCost,
  })

  // An optional file sent with the form stays internal. Never fails the request.
  const attachment = formData.get('attachment')
  if (attachment instanceof File && attachment.size > 0) {
    await attachIntakeFile({
      agencyId,
      projectId,
      file: attachment,
      uploaderName: agencyName || 'Agency',
      uploadedBy: user.id,
    })
  }

  await markIntakeSubmissionSynced(submissionId, { projectId })
  await deleteFormDraft({ userId: user.id, kind: 'service_request', context: { service_key: serviceKey } })

  // Tell our team. Runs after the response, and can never fail the request.
  after(() =>
    notifyAdmins({
      kind: 'credit_project',
      agencyName,
      clientName: account.name,
      serviceTitle: service.label,
      accountId,
      credits: service.baseCreditCost,
      requestedBy: user.email ?? undefined,
      projectId,
    })
  )

  redirect(`/dashboard/projects/${projectId}`)
}
