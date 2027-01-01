'use server'

import { redirect } from 'next/navigation'
import { after } from 'next/server'
import { revalidatePath } from 'next/cache'
import { createClient } from '@/lib/supabase/server'
import { getServiceByKey } from '@/lib/service-catalog'
import { getClientForm } from '@/lib/forms-data'
import { toIntake } from '@/lib/forms'
import { answerRows, formatValue } from '@/lib/intake-summary'
import { getAgencyCreditBalance, spendAgencyCredits } from '@/lib/credits'
import {
  attachIntakeFile,
  collectAnswers,
  createIntakeProject,
  formFiles,
  deleteIntakeProject,
  linkServiceRequest,
} from '@/lib/project-intake'
import {
  recordIntakeSubmission,
  markIntakeSubmissionSynced,
  formDataToPlainObject,
} from '@/lib/intake-submissions'
import { claimOrder, finishOrder, orderKey, releaseOrder } from '@/lib/order-once'
import { deleteFormDraft } from '@/lib/form-drafts'
import { notifyAdmins, notifyCreditsBlocked, notifyIntakeFailed } from '@/lib/admin-notify'

// Handles a service request: spends the credits and creates the project. The answers show
// under the project's details, to the team and to the agency that sent them.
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
    redirect(`/dashboard/request/${serviceKey}?error=` + encodeURIComponent('That account could not be found.'))
  }

  const order = orderKey(user.id, formData)
  const claim = await claimOrder(order)
  if (claim.state === 'done') redirect(`/dashboard/projects/${claim.projectId}`)
  if (claim.state === 'busy') redirect('/dashboard/projects')

  // A cheap up-front check so an obviously insufficient balance never creates a project. The atomic
  // spend below is still the real gate.
  const balance = await getAgencyCreditBalance(agencyId)
  if (balance < service.baseCreditCost) {
    await releaseOrder(order)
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

  // The questions come from the published form (or our own code), never from the browser.
  const { fields, sections } = toIntake(await getClientForm(service))
  const answers = collectAnswers(formData, fields)

  // Services with no dedicated questions fall back to a free-text description.
  const genericDescription = String(formData.get('description') || '').trim()
  const projectAnswers =
    fields.length > 0
      ? answerRows(fields, sections, answers)
      : genericDescription
        ? [{ q: 'Description', a: genericDescription }]
        : []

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
    answers: projectAnswers,
  })
  if (!created.ok) {
    await releaseOrder(order)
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
    await releaseOrder(order)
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
  await finishOrder(order, projectId)
  // The sidebar balance lives in the shared dashboard layout, so refresh it now.
  revalidatePath('/dashboard', 'layout')

  await linkServiceRequest({
    agencyId,
    accountId,
    projectId,
    serviceKey: service.key,
    baseCreditCost: service.baseCreditCost,
  })

  // Files sent with the form show under Files on the project. Never fails the request.
  const extra = formData.get('attachment')
  for (const attachment of [...formFiles(formData, fields), ...(extra instanceof File && extra.size > 0 ? [extra] : [])]) {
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
