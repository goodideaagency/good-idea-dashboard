import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { MANAGED_SERVICES } from './service-catalog'

// ---- fake database -------------------------------------------------------
let adminRows: { email: string }[] = []
let lookupFails = false
let subscriptionRow: Record<string, unknown> | null = null
let agencyRow: { name: string } | null = null
let loggedKeys: Set<string>
let logError: { code: string; message: string } | null = null

vi.mock('./supabase/admin', () => ({
  createAdminClient: () => ({
    from: (table: string) => {
      if (table === 'admins') {
        return {
          select: async () => {
            if (lookupFails) throw new Error('database down')
            return { data: adminRows }
          },
        }
      }
      if (table === 'admin_event_log') {
        return {
          insert: async (row: { event_key: string }) => {
            if (logError) return { error: logError }
            if (loggedKeys.has(row.event_key)) return { error: { code: '23505', message: 'duplicate key' } }
            loggedKeys.add(row.event_key)
            return { error: null }
          },
        }
      }
      if (table === 'subscriptions') {
        return { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: subscriptionRow }) }) }) }
      }
      if (table === 'agencies') {
        return { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: agencyRow }) }) }) }
      }
      throw new Error(`unexpected table ${table}`)
    },
  }),
}))

import {
  notifyAdmins,
  getAdminRecipients,
  notifyPaymentFailed,
  notifySubscriptionEnding,
  notifyNewAgency,
  notifyNewClient,
  notifyIntakeFailed,
  notifyCreditsBlocked,
  type AdminEvent,
} from './admin-notify'

// ---- fake mail service ---------------------------------------------------
type Sent = { from: string; to: string; subject: string; html: string }
let sent: Sent[]
const realFetch = globalThis.fetch

const event: AdminEvent = {
  kind: 'service_added',
  agencyName: 'Digitac',
  clientName: 'Acme Plumbing',
  serviceTitle: 'White Label PPC',
  accountId: 'acc-1',
  requestedBy: 'dana@digitac.example',
  clickupTaskId: 'task-9',
}

beforeEach(() => {
  sent = []
  loggedKeys = new Set()
  logError = null
  lookupFails = false
  adminRows = [{ email: 'Boss@ItsGoodIdea.example' }, { email: 'second@itsgoodidea.example' }]
  subscriptionRow = {
    agency_id: 'ag-1',
    account_id: 'acc-1',
    product_name: 'White Label PPC',
    accounts: { name: 'Acme Plumbing' },
  }
  agencyRow = { name: 'Digitac' }
  process.env.RESEND_API_KEY = 'key'
  process.env.RESEND_FROM_EMAIL = 'notifications@itsgoodidea.example'
  process.env.SUPERADMIN_EMAIL = 'boss@itsgoodidea.example' // same person as a table row, different case
  process.env.NEXT_PUBLIC_APP_URL = 'https://platform.example.com'
  globalThis.fetch = (async (_url: unknown, init?: { body?: string }) => {
    sent.push(JSON.parse(String(init?.body)))
    return { ok: true, status: 200, text: async () => '' }
  }) as unknown as typeof fetch
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => {
  globalThis.fetch = realFetch
  vi.restoreAllMocks()
})

const subjects = () => [...new Set(sent.map((m) => m.subject))]

describe('getAdminRecipients', () => {
  it('combines the master account and the admins table, once each, lower-cased', async () => {
    expect((await getAdminRecipients()).sort()).toEqual([
      'boss@itsgoodidea.example',
      'second@itsgoodidea.example',
    ])
  })

  it('drops entries that are not email addresses', async () => {
    adminRows = [{ email: 'not an address' }, { email: 'bad@' }, { email: 'ok@x.example' }]
    process.env.SUPERADMIN_EMAIL = ''
    expect(await getAdminRecipients()).toEqual(['ok@x.example'])
  })
})

describe('new service and credit project', () => {
  it('sends one email per admin, as Good Idea Admin, with the requested subject', async () => {
    await notifyAdmins(event)
    expect(sent).toHaveLength(2)
    expect(sent.map((m) => m.to).sort()).toEqual(['boss@itsgoodidea.example', 'second@itsgoodidea.example'])
    for (const m of sent) {
      expect(m.from).toBe('Good Idea Admin <notifications@itsgoodidea.example>')
      expect(m.subject).toBe('New Service Added: Acme Plumbing - White Label PPC')
      expect(m.html).toContain('Digitac')
      expect(m.html).toContain('dana@digitac.example')
      expect(m.html).toContain('https://platform.example.com/admin/accounts/acc-1')
      expect(m.html).toContain('https://app.clickup.com/t/task-9')
    }
  })

  it('names credit projects and shows the credits spent', async () => {
    await notifyAdmins({ ...event, kind: 'credit_project', serviceTitle: 'PPC Account Audit', credits: 4 })
    expect(sent[0].subject).toBe('New Credit Project: Acme Plumbing - PPC Account Audit')
    expect(sent[0].html).toContain('4 credits')
  })

  it('a double-submitted request only emails once', async () => {
    await notifyAdmins(event)
    await notifyAdmins(event)
    expect(sent).toHaveLength(2) // two admins, one round
  })

  it('escapes a hostile client name in the email body', async () => {
    await notifyAdmins({ ...event, clientName: '<script>alert(1)</script>', clickupTaskId: 'task-10' })
    for (const m of sent) {
      expect(m.html).not.toContain('<script>')
      expect(m.html).toContain('&lt;script&gt;')
    }
  })
})

describe('safety: a notification can never break what it reports on', () => {
  it('does nothing, and does not fail, when there are no admins', async () => {
    adminRows = []
    process.env.SUPERADMIN_EMAIL = ''
    await expect(notifyAdmins(event)).resolves.toBeUndefined()
    expect(sent).toHaveLength(0)
  })

  it('never throws, even when the mail service is down', async () => {
    globalThis.fetch = (async () => {
      throw new Error('network down')
    }) as unknown as typeof fetch
    await expect(notifyAdmins(event)).resolves.toBeUndefined()
  })

  it('never throws when the admin list cannot be read at all', async () => {
    lookupFails = true
    await expect(notifyAdmins(event)).resolves.toBeUndefined()
    expect(sent).toHaveLength(0)
    expect(console.error).toHaveBeenCalled() // logged, not silent
  })

  it('treats an empty admin lookup as no extra admins', async () => {
    adminRows = null as unknown as { email: string }[]
    await expect(notifyAdmins(event)).resolves.toBeUndefined()
    expect(sent).toHaveLength(1) // the master account still gets it
  })

  it('still sends if the already-sent log cannot be reached (a repeat beats a miss)', async () => {
    logError = { code: '42P01', message: 'relation "admin_event_log" does not exist' }
    await notifyAdmins(event)
    expect(sent).toHaveLength(2)
    expect(console.error).toHaveBeenCalled()
  })
})

describe('payment failed', () => {
  const input = {
    stripeSubscriptionId: 'sub_1',
    invoiceId: 'in_1',
    amountCents: 100000,
    currency: 'usd',
    attemptCount: 2,
    hostedInvoiceUrl: 'https://invoice.stripe.com/i/abc',
  }

  it('emails the team with the agency, service, amount and invoice link', async () => {
    await notifyPaymentFailed(input)
    expect(subjects()).toEqual(['Payment Failed: Digitac - White Label PPC'])
    const html = sent[0].html
    expect(html).toContain('$1,000.00')
    expect(html).toContain('Acme Plumbing')
    expect(html).toContain('https://invoice.stripe.com/i/abc')
    expect(html).toContain('https://platform.example.com/admin/agencies/ag-1')
  })

  it('emails once per invoice, however many times Stripe retries it', async () => {
    await notifyPaymentFailed(input)
    await notifyPaymentFailed({ ...input, attemptCount: 3 })
    await notifyPaymentFailed({ ...input, attemptCount: 4 })
    expect(sent).toHaveLength(2) // two admins, one round
  })

  it('a different failed invoice does email again', async () => {
    await notifyPaymentFailed(input)
    await notifyPaymentFailed({ ...input, invoiceId: 'in_2' })
    expect(sent).toHaveLength(4)
  })

  it('stays quiet, and does not record it, if we do not know the subscription yet', async () => {
    subscriptionRow = null
    await notifyPaymentFailed(input)
    expect(sent).toHaveLength(0)
    expect(loggedKeys.size).toBe(0)
    // Stripe retries once we know about it: now it sends.
    subscriptionRow = { agency_id: 'ag-1', account_id: null, product_name: 'White Label PPC', accounts: null }
    await notifyPaymentFailed(input)
    expect(sent).toHaveLength(2)
  })
})

describe('cancellations', () => {
  it('a cancellation that took effect', async () => {
    await notifySubscriptionEnding({ kind: 'subscription_canceled', stripeSubscriptionId: 'sub_1', endsAt: 1798761600 })
    expect(subjects()).toEqual(['Subscription Canceled: Digitac - White Label PPC'])
    expect(sent[0].html).toContain('January 1, 2027')
  })

  it('a cancellation scheduled for the end of the period', async () => {
    await notifySubscriptionEnding({ kind: 'cancellation_scheduled', stripeSubscriptionId: 'sub_1', endsAt: 1798761600 })
    expect(subjects()).toEqual(['Cancellation Scheduled: Digitac - White Label PPC'])
    expect(sent[0].html).toContain('Service ends')
    expect(sent[0].html).toContain('January 1, 2027')
  })

  it('a re-delivered event does not email twice', async () => {
    const i = { kind: 'subscription_canceled' as const, stripeSubscriptionId: 'sub_1', endsAt: 1798761600 }
    await notifySubscriptionEnding(i)
    await notifySubscriptionEnding(i)
    expect(sent).toHaveLength(2)
  })

  it('a scheduled cancellation, then un-scheduled and scheduled again for another date, emails again', async () => {
    await notifySubscriptionEnding({ kind: 'cancellation_scheduled', stripeSubscriptionId: 'sub_1', endsAt: 1798761600 })
    await notifySubscriptionEnding({ kind: 'cancellation_scheduled', stripeSubscriptionId: 'sub_1', endsAt: 1801440000 })
    expect(sent).toHaveLength(4)
  })

  it('stays quiet for a subscription we do not know', async () => {
    subscriptionRow = null
    await notifySubscriptionEnding({ kind: 'subscription_canceled', stripeSubscriptionId: 'sub_x' })
    expect(sent).toHaveLength(0)
  })
})

describe('new agency', () => {
  it('names the plan from the catalog', async () => {
    const plan = MANAGED_SERVICES[0]
    await notifyNewAgency({
      agencyId: 'ag-1',
      agencyName: 'Digitac',
      ownerName: 'Rylie',
      ownerEmail: 'rylie@digitac.example',
      priceId: plan.priceId,
    })
    expect(subjects()).toEqual([`New Agency Signed Up: Digitac - ${plan.label}`])
    expect(sent[0].html).toContain('rylie@digitac.example')
    expect(sent[0].html).toContain('https://platform.example.com/admin/agencies/ag-1')
  })

  it('calls an unrecognised price a credit plan', async () => {
    await notifyNewAgency({ agencyId: 'ag-1', agencyName: 'Digitac', priceId: 'price_unknown' })
    expect(subjects()).toEqual(['New Agency Signed Up: Digitac - Credit plan'])
  })

  it('the webhook and the return page both calling it only emails once', async () => {
    await notifyNewAgency({ agencyId: 'ag-1', agencyName: 'Digitac' })
    await notifyNewAgency({ agencyId: 'ag-1', agencyName: 'Digitac' })
    expect(sent).toHaveLength(2)
  })
})

describe('new client', () => {
  it('names the client and the agency that added them', async () => {
    await notifyNewClient({
      accountId: 'acc-7',
      clientName: 'Acme Plumbing',
      website: 'https://acme.example',
      agencyName: 'Digitac',
      addedBy: 'dana@digitac.example',
    })
    expect(subjects()).toEqual(['New Client Added: Acme Plumbing - Digitac'])
    expect(sent[0].html).toContain('https://acme.example')
    expect(sent[0].html).toContain('https://platform.example.com/admin/accounts/acc-7')
  })
})

describe('intake did not reach ClickUp', () => {
  const input = {
    submissionId: 'sub-1',
    agencyName: 'Digitac',
    clientName: 'Acme Plumbing',
    serviceTitle: 'White Label PPC',
    reason: 'ClickUp would not create the internal task.',
  }

  it('says what happened and reassures that the answers are saved', async () => {
    await notifyIntakeFailed(input)
    expect(subjects()).toEqual(['Intake Not Synced: Acme Plumbing - White Label PPC'])
    expect(sent[0].html).toContain('ClickUp would not create the internal task.')
    expect(sent[0].html).toContain('Nothing is lost')
    expect(sent[0].html).toContain('https://platform.example.com/admin/intake-recovery')
  })

  it('two failures on the same submission email once', async () => {
    await notifyIntakeFailed(input)
    await notifyIntakeFailed({ ...input, reason: 'ClickUp would not create the clients task.' })
    expect(sent).toHaveLength(2)
  })

  it('still emails when the submission id is unknown', async () => {
    await notifyIntakeFailed({ ...input, submissionId: null })
    expect(sent).toHaveLength(2)
  })
})

describe('not enough credits', () => {
  const input = {
    agencyId: 'ag-1',
    agencyName: 'Digitac',
    clientName: 'Acme Plumbing',
    serviceKey: 'ppc-audit',
    serviceTitle: 'PPC Account Audit',
    creditsNeeded: 4,
    creditsAvailable: 1,
  }

  it('shows what was needed and what they had', async () => {
    await notifyCreditsBlocked(input)
    expect(subjects()).toEqual(['Not Enough Credits: Acme Plumbing - PPC Account Audit'])
    expect(sent[0].html).toContain('Credits needed')
    expect(sent[0].html).toContain('Credits available')
  })

  it('an agency retrying the same service does not email again that day', async () => {
    await notifyCreditsBlocked(input)
    await notifyCreditsBlocked(input)
    expect(sent).toHaveLength(2)
  })

  it('a different service does email', async () => {
    await notifyCreditsBlocked(input)
    await notifyCreditsBlocked({ ...input, serviceKey: 'other', serviceTitle: 'Other Service' })
    expect(sent).toHaveLength(4)
  })
})
