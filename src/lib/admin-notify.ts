import { createAdminClient } from './supabase/admin'
import { sendNotificationEmail } from './resend'
import { getManagedServiceByPriceId } from './service-catalog'
import {
  adminSubject,
  renderAdminEmail,
  ADMIN_SENDER_NAME,
  type AdminEventKind,
  type AdminEmailContent,
} from './email-format'

// Emails to OUR team when a client or agency does something worth knowing
// about. Sent as "Good Idea Admin".
//
// Best effort, by design: every function here runs AFTER the thing it reports
// has already succeeded (a client's request, a Stripe event), so none of them
// may throw or hold that up. A failure is logged and swallowed.

// ---------------------------------------------------------------------------
// Who gets it, and the safe delivery path every event goes through
// ---------------------------------------------------------------------------

// Everyone with admin access: the admins table plus the master account from
// the environment (which always has access, even without a table row).
export async function getAdminRecipients(): Promise<string[]> {
  const emails = new Set<string>()
  const master = (process.env.SUPERADMIN_EMAIL ?? '').trim().toLowerCase()
  if (master) emails.add(master)

  const { data } = await createAdminClient().from('admins').select('email')
  for (const row of data ?? []) {
    const e = String(row.email ?? '').trim().toLowerCase()
    if (e) emails.add(e)
  }
  // Drop anything that is not shaped like an address, rather than send it on.
  // ".invalid" is reserved for made-up addresses (our test logins) and can never receive mail.
  return [...emails].filter((e) => /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(e) && !e.endsWith('.invalid'))
}

// "Have we already emailed about this exact thing?" Stripe re-delivers events
// and retries a failed payment for weeks; without this the team would get the
// same email again each time. Returns true if this caller should send.
//
// If the log itself cannot be reached (for example its table was not created
// yet) we send anyway: a repeated email is better than a missed alert.
async function claimEvent(key: string): Promise<boolean> {
  const { error } = await createAdminClient().from('admin_event_log').insert({ event_key: key })
  if (!error) return true
  if (error.code === '23505') return false // unique violation: already sent
  console.error('admin_event_log unavailable, sending without de-duplication:', error.message)
  return true
}

type AdminEmail = {
  kind: AdminEventKind
  first: string
  second: string
  rows: AdminEmailContent['rows']
  button?: { label: string; path: string } // a page in the admin area
  link?: { label: string; url: string } // an outside page (ClickUp, Stripe)
  dedupeKey?: string
}

async function deliver(email: AdminEmail): Promise<void> {
  try {
    if (email.dedupeKey && !(await claimEvent(email.dedupeKey))) return

    const recipients = await getAdminRecipients()
    if (recipients.length === 0) return

    const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? ''
    const subject = adminSubject(email.kind, email.first, email.second)
    const html = renderAdminEmail({
      heading: subject,
      rows: email.rows,
      button: email.button ? { label: email.button.label, url: `${appUrl}${email.button.path}` } : undefined,
      link: email.link,
      logoUrl: `${appUrl}/good-idea-logo-dark.png`,
    })

    // One email per admin, so nobody sees the others' addresses.
    await Promise.all(
      recipients.map((to) => sendNotificationEmail(to, subject, html, ADMIN_SENDER_NAME))
    )
  } catch (err) {
    console.error('admin notification failed:', err)
  }
}

function money(cents: number, currency: string): string {
  try {
    return new Intl.NumberFormat('en-US', { style: 'currency', currency: currency.toUpperCase() }).format(
      cents / 100
    )
  } catch {
    return `${(cents / 100).toFixed(2)} ${currency}`
  }
}

const projectLink = (id?: string | null) => {
  const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? ''
  return id ? { label: 'Open the project', url: `${appUrl}/team/projects/${id}` } : undefined
}

// ---------------------------------------------------------------------------
// Work a client starts
// ---------------------------------------------------------------------------

export type AdminEvent = {
  kind: 'service_added' | 'credit_project' | 'paid_project'
  agencyName: string // our customer (the agency)
  clientName: string // the agency's client (accounts.name)
  serviceTitle: string
  accountId: string
  credits?: number // credit projects only
  paid?: string // one-off paid projects only, e.g. "$1,000"
  requestedBy?: string // the agency user's email
  projectId?: string | null // the project our team works from
}

export async function notifyAdmins(event: AdminEvent): Promise<void> {
  await deliver({
    kind: event.kind,
    first: event.clientName,
    second: event.serviceTitle,
    rows: [
      { label: 'Agency', value: event.agencyName },
      { label: 'Client', value: event.clientName },
      { label: 'Service', value: event.serviceTitle },
      { label: 'Credits', value: event.credits !== undefined ? `${event.credits} credits` : '' },
      { label: 'Paid', value: event.paid ?? '' },
      { label: 'Requested by', value: event.requestedBy ?? '' },
    ],
    button: { label: 'View client', path: `/team/accounts/${event.accountId}` },
    link: projectLink(event.projectId),
    // A double-submitted request creates one project, so its id is a safe "same request" key.
    // Without one, no de-duplication.
    dedupeKey: event.projectId ? `${event.kind}:${event.projectId}` : undefined,
  })
}

// An agency adds a client of its own, after signup.
export async function notifyNewClient(input: {
  accountId: string
  clientName: string
  website?: string | null
  agencyName: string
  addedBy?: string
}): Promise<void> {
  await deliver({
    kind: 'client_added',
    first: input.clientName,
    second: input.agencyName,
    rows: [
      { label: 'Client', value: input.clientName },
      { label: 'Website', value: input.website ?? '' },
      { label: 'Agency', value: input.agencyName },
      { label: 'Added by', value: input.addedBy ?? '' },
    ],
    button: { label: 'View client', path: `/team/accounts/${input.accountId}` },
    dedupeKey: `client_added:${input.accountId}`,
  })
}

// ---------------------------------------------------------------------------
// Things that need a person
// ---------------------------------------------------------------------------

// A request reached the platform but not ClickUp (or only half of it did).
// The answers are always saved first, so nothing is lost: this says "look".
export async function notifyIntakeFailed(input: {
  submissionId?: string | null
  agencyName: string
  clientName: string
  serviceTitle: string
  reason: string
  submittedBy?: string
}): Promise<void> {
  await deliver({
    kind: 'intake_failed',
    first: input.clientName,
    second: input.serviceTitle,
    rows: [
      { label: 'Agency', value: input.agencyName },
      { label: 'Client', value: input.clientName },
      { label: 'Service', value: input.serviceTitle },
      { label: 'What happened', value: input.reason },
      { label: 'Status', value: "The agency's answers are saved in Intake Recovery. Nothing is lost." },
      { label: 'Submitted by', value: input.submittedBy ?? '' },
    ],
    button: { label: 'Open Intake Recovery', path: '/team/intake' },
    dedupeKey: input.submissionId ? `intake_failed:${input.submissionId}` : undefined,
  })
}

// An agency tried to request something and did not have the credits: a sales
// opening. At most one email per agency, service, and day.
export async function notifyCreditsBlocked(input: {
  agencyId: string
  agencyName: string
  clientName: string
  serviceKey: string
  serviceTitle: string
  creditsNeeded: number
  creditsAvailable: number
  requestedBy?: string
}): Promise<void> {
  const day = new Date().toISOString().slice(0, 10)
  await deliver({
    kind: 'credits_blocked',
    first: input.clientName,
    second: input.serviceTitle,
    rows: [
      { label: 'Agency', value: input.agencyName },
      { label: 'Client', value: input.clientName },
      { label: 'Service', value: input.serviceTitle },
      { label: 'Credits needed', value: String(input.creditsNeeded) },
      { label: 'Credits available', value: String(input.creditsAvailable) },
      { label: 'Requested by', value: input.requestedBy ?? '' },
    ],
    button: { label: 'View agency', path: `/team/agencies/${input.agencyId}` },
    dedupeKey: `credits_blocked:${input.agencyId}:${input.serviceKey}:${day}`,
  })
}

// ---------------------------------------------------------------------------
// Money and agencies (driven by Stripe)
// ---------------------------------------------------------------------------

// Names for a subscription Stripe is talking about, from our own tables.
// Returns null if we do not know it yet (a brand-new subscription can be
// mentioned before our own record of it exists).
async function subscriptionContext(stripeSubscriptionId: string) {
  const admin = createAdminClient()
  const { data: sub } = await admin
    .from('subscriptions')
    .select('agency_id, account_id, product_name, accounts(name)')
    .eq('stripe_subscription_id', stripeSubscriptionId)
    .maybeSingle()
  if (!sub?.agency_id) return null
  const { data: agency } = await admin.from('agencies').select('name').eq('id', sub.agency_id).maybeSingle()
  return {
    agencyId: sub.agency_id as string,
    accountId: (sub.account_id as string | null) ?? null,
    agencyName: (agency?.name as string | undefined) ?? 'Unknown agency',
    clientName: (sub.accounts as { name?: string } | null)?.name ?? '',
    serviceTitle: (sub.product_name as string | null) ?? 'Subscription',
  }
}

export async function notifyPaymentFailed(input: {
  stripeSubscriptionId: string
  invoiceId: string
  amountCents: number
  currency: string
  attemptCount?: number | null
  hostedInvoiceUrl?: string | null
}): Promise<void> {
  try {
    const ctx = await subscriptionContext(input.stripeSubscriptionId)
    // Unknown yet: stay quiet WITHOUT recording it, so Stripe's retry of this
    // same failure can still send the email once we know the subscription.
    if (!ctx) return
    await deliver({
      kind: 'payment_failed',
      first: ctx.agencyName,
      second: ctx.serviceTitle,
      rows: [
        { label: 'Agency', value: ctx.agencyName },
        { label: 'Client', value: ctx.clientName },
        { label: 'Service', value: ctx.serviceTitle },
        { label: 'Amount', value: money(input.amountCents, input.currency) },
        { label: 'Attempt', value: input.attemptCount ? String(input.attemptCount) : '' },
      ],
      button: { label: 'View agency', path: `/team/agencies/${ctx.agencyId}` },
      link: input.hostedInvoiceUrl ? { label: 'Open the invoice in Stripe', url: input.hostedInvoiceUrl } : undefined,
      // One email per failed invoice, however many times Stripe retries it.
      dedupeKey: `payment_failed:${input.invoiceId}`,
    })
  } catch (err) {
    console.error('notifyPaymentFailed failed:', err)
  }
}

export async function notifySubscriptionEnding(input: {
  kind: 'cancellation_scheduled' | 'subscription_canceled'
  stripeSubscriptionId: string
  endsAt?: number | null // unix seconds
}): Promise<void> {
  try {
    const ctx = await subscriptionContext(input.stripeSubscriptionId)
    if (!ctx) return
    const ends = input.endsAt
      ? new Date(input.endsAt * 1000).toLocaleDateString('en-US', {
          year: 'numeric',
          month: 'long',
          day: 'numeric',
          timeZone: 'UTC',
        })
      : ''
    await deliver({
      kind: input.kind,
      first: ctx.agencyName,
      second: ctx.serviceTitle,
      rows: [
        { label: 'Agency', value: ctx.agencyName },
        { label: 'Client', value: ctx.clientName },
        { label: 'Service', value: ctx.serviceTitle },
        { label: input.kind === 'cancellation_scheduled' ? 'Service ends' : 'Ended', value: ends },
      ],
      button: { label: 'View agency', path: `/team/agencies/${ctx.agencyId}` },
      dedupeKey: `${input.kind}:${input.stripeSubscriptionId}:${input.endsAt ?? ''}`,
    })
  } catch (err) {
    console.error('notifySubscriptionEnding failed:', err)
  }
}

// A brand-new agency finished signup checkout. Called from both places that
// complete a signup (the Stripe webhook and the checkout return page); the
// per-agency key makes whichever runs second a no-op.
export async function notifyNewAgency(input: {
  agencyId: string
  agencyName: string
  ownerName?: string | null
  ownerEmail?: string | null
  priceId?: string | null
}): Promise<void> {
  const plan = (input.priceId && getManagedServiceByPriceId(input.priceId)?.label) || 'Credit plan'
  await deliver({
    kind: 'agency_signup',
    first: input.agencyName,
    second: plan,
    rows: [
      { label: 'Agency', value: input.agencyName },
      { label: 'Owner', value: input.ownerName ?? '' },
      { label: 'Owner email', value: input.ownerEmail ?? '' },
      { label: 'Plan', value: plan },
    ],
    button: { label: 'View agency', path: `/team/agencies/${input.agencyId}` },
    dedupeKey: `agency_signup:${input.agencyId}`,
  })
}
