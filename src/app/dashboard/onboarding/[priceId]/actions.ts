'use server'

import { redirect } from 'next/navigation'
import { after } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { getManagedServiceByPriceId } from '@/lib/service-catalog'
import { getClientForm } from '@/lib/forms-data'
import { toIntake } from '@/lib/forms'
import { answerRows, formatValue } from '@/lib/intake-summary'
import { attachIntakeFile, collectAnswers, createIntakeProject, formFiles } from '@/lib/project-intake'
import {
  recordIntakeSubmission,
  markIntakeSubmissionSynced,
  formDataToPlainObject,
} from '@/lib/intake-submissions'
import { claimOrder, finishOrder, orderKey, releaseOrder } from '@/lib/order-once'
import { deleteFormDraft } from '@/lib/form-drafts'
import { notifyAdmins, notifyIntakeFailed } from '@/lib/admin-notify'

// Completes setup for a just-purchased managed service: creates the project (client status "ongoing",
// matching the Ongoing Services card) with the intake answers under its project details.
export async function submitManagedServiceIntake(formData: FormData) {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) redirect('/login')

  const priceId = String(formData.get('price_id') || '').trim()
  const accountId = String(formData.get('account_id') || '').trim()
  const service = getManagedServiceByPriceId(priceId)
  if (!service || !accountId) redirect('/dashboard')

  // Row rules ensure this only returns the client if it belongs to the caller's agency.
  const { data: account } = await supabase
    .from('accounts')
    .select('id, name, agency_id, agencies(name)')
    .eq('id', accountId)
    .maybeSingle<{ id: string; name: string; agency_id: string; agencies: { name: string } | null }>()
  if (!account) {
    redirect(
      `/dashboard/onboarding/${priceId}?account_id=${accountId}&error=` +
        encodeURIComponent('That account could not be found.')
    )
  }

  // The questions come from the published form (or our own code), never from the browser.
  const { fields, sections } = toIntake(await getClientForm(service))
  const answers = collectAnswers(formData, fields)

  const agencyName = account.agencies?.name ?? ''

  // One purchase, one project: the key is the subscription itself.
  const { data: sub } = await createAdminClient()
    .from('subscriptions')
    .select('id')
    .eq('account_id', account.id)
    .eq('stripe_price_id', priceId)
    .in('status', ['active', 'trialing', 'past_due'])
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle()
  const order = sub ? `setup:${sub.id}` : orderKey(user.id, formData)
  const claim = await claimOrder(order)
  if (claim.state === 'done') redirect(`/dashboard/projects/${claim.projectId}`)
  if (claim.state === 'busy') redirect('/dashboard/projects')

  // Saved before anything else happens. A real client once lost a full intake when an expired session
  // bounced their submission before anything was persisted -- see lib/intake-submissions.ts.
  const submissionId = await recordIntakeSubmission({
    kind: 'managed_service_intake',
    agencyId: account.agency_id,
    accountId: account.id,
    userId: user.id,
    context: { price_id: priceId },
    formEntries: formDataToPlainObject(formData),
    readable: fields.map((f) => ({
      question: f.name,
      answer: formatValue(f, answers.find((a) => a.id === f.id)?.value),
    })),
  })

  const created = await createIntakeProject({
    agencyId: account.agency_id,
    accountId: account.id,
    userId: user.id,
    title: service.clientTaskName,
    serviceKey: service.key,
    clientStatusKey: 'ongoing',
    creditCost: null,
    answers: answerRows(fields, sections, answers),
  })
  if (!created.ok) {
    await releaseOrder(order)
    after(() =>
      notifyIntakeFailed({
        submissionId,
        agencyName,
        clientName: account.name,
        serviceTitle: service.label,
        reason: 'The project could not be created, so setup did not finish.',
        submittedBy: user.email ?? undefined,
      })
    )
    redirect(
      `/dashboard/onboarding/${priceId}?account_id=${accountId}&error=` +
        encodeURIComponent('Could not finish setup. Please try again.')
    )
  }

  await finishOrder(order, created.id)
  // Files sent with the form show under Files on the project. Never fails the setup.
  for (const file of formFiles(formData, fields)) {
    await attachIntakeFile({
      agencyId: account.agency_id,
      projectId: created.id,
      file,
      uploaderName: agencyName || 'Agency',
      uploadedBy: user.id,
    })
  }

  await markIntakeSubmissionSynced(submissionId, { projectId: created.id })
  await deleteFormDraft({ userId: user.id, kind: 'managed_service_intake', context: { price_id: priceId } })

  // Tell our team. Runs after the response, and can never fail the setup.
  after(() =>
    notifyAdmins({
      kind: 'service_added',
      agencyName,
      clientName: account.name,
      serviceTitle: service.label,
      accountId: account.id,
      requestedBy: user.email ?? undefined,
      projectId: created.id,
    })
  )

  redirect(`/dashboard/projects/${created.id}`)
}
