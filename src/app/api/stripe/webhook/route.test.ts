import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

// ---- everything outside the handler is replaced with a fake ----------------
let stripeEvent: Record<string, unknown>
const retrieve = vi.fn()
vi.mock('@/lib/stripe', () => ({
  stripe: { webhooks: { constructEvent: () => stripeEvent }, subscriptions: { retrieve: (id: string) => retrieve(id) } },
}))
vi.mock('@/lib/subscriptions', () => ({ upsertSubscriptionFromStripe: vi.fn(async () => ({})) }))
// The handler's own first step looks the subscription up; "not found" is fine
// here, it simply skips the in-app notification and moves on to ours.
vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => ({
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null }) }) }) }),
  }),
}))
vi.mock('@/lib/credits', () => ({
  forfeitAgencyCredits: vi.fn(),
  grantAgencyCredits: vi.fn(),
  grantTopupCredits: vi.fn(),
}))
const provision = vi.fn()
vi.mock('@/lib/signup', () => ({ provisionSignupAgency: (...a: unknown[]) => provision(...a) }))
vi.mock('@/lib/payment-notifications', () => ({ createPaymentNotification: vi.fn() }))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))

const notifyPaymentFailed = vi.fn(async () => {})
const notifySubscriptionEnding = vi.fn(async () => {})
const notifyNewAgency = vi.fn(async () => {})
vi.mock('@/lib/admin-notify', () => ({
  notifyPaymentFailed: (...a: unknown[]) => notifyPaymentFailed(...(a as [])),
  notifySubscriptionEnding: (...a: unknown[]) => notifySubscriptionEnding(...(a as [])),
  notifyNewAgency: (...a: unknown[]) => notifyNewAgency(...(a as [])),
}))

// after() only works inside a real request; collect the callbacks and run
// them by hand once the handler has replied, as the platform would.
let afterTasks: (() => unknown)[] = []
vi.mock('next/server', async (orig) => ({
  ...(await orig<typeof import('next/server')>()),
  after: (fn: () => unknown) => {
    afterTasks.push(fn)
  },
}))

import { POST } from './route'
import { upsertSubscriptionFromStripe } from '@/lib/subscriptions'

async function deliver(event: Record<string, unknown>) {
  stripeEvent = event
  const res = await POST(
    new NextRequest('https://platform.example.com/api/stripe/webhook', {
      method: 'POST',
      body: '{}',
      headers: { 'stripe-signature': 'sig' },
    })
  )
  const status = res.status
  for (const t of afterTasks) await t()
  return status
}

beforeEach(() => {
  afterTasks = []
  process.env.STRIPE_WEBHOOK_SECRET = 'whsec_test'
  vi.clearAllMocks()
  retrieve.mockImplementation(async () => (stripeEvent.data as { object: unknown }).object)
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

// A subscription with no agency tag keeps the handler on the simple path.
const sub = (over: Record<string, unknown> = {}) => ({
  id: 'sub_1',
  metadata: {},
  status: 'active',
  cancel_at_period_end: false,
  cancel_at: null,
  ended_at: null,
  canceled_at: null,
  ...over,
})

describe('cancellations', () => {
  it('a subscription that ended tells the team', async () => {
    const status = await deliver({
      type: 'customer.subscription.deleted',
      data: { object: sub({ status: 'canceled', ended_at: 1798761600 }) },
    })
    expect(status).toBe(200)
    expect(notifySubscriptionEnding).toHaveBeenCalledWith({
      kind: 'subscription_canceled',
      stripeSubscriptionId: 'sub_1',
      endsAt: 1798761600,
    })
  })

  it('newly scheduling a cancellation for the end of the period tells the team', async () => {
    const status = await deliver({
      type: 'customer.subscription.updated',
      data: {
        object: sub({ cancel_at_period_end: true, cancel_at: 1798761600 }),
        previous_attributes: { cancel_at_period_end: false },
      },
    })
    expect(status).toBe(200)
    expect(notifySubscriptionEnding).toHaveBeenCalledWith({
      kind: 'cancellation_scheduled',
      stripeSubscriptionId: 'sub_1',
      endsAt: 1798761600,
    })
  })

  it('an ordinary update (a renewal, a plan change) does not', async () => {
    await deliver({
      type: 'customer.subscription.updated',
      data: { object: sub(), previous_attributes: { status: 'past_due' } },
    })
    expect(notifySubscriptionEnding).not.toHaveBeenCalled()
  })

  it('an update to a cancellation that was ALREADY scheduled does not repeat it', async () => {
    await deliver({
      type: 'customer.subscription.updated',
      data: {
        object: sub({ cancel_at_period_end: true, cancel_at: 1798761600 }),
        previous_attributes: { current_period_end: 1 }, // something else changed
      },
    })
    expect(notifySubscriptionEnding).not.toHaveBeenCalled()
  })

  it('UN-scheduling a cancellation does not email', async () => {
    await deliver({
      type: 'customer.subscription.updated',
      data: { object: sub({ cancel_at_period_end: false }), previous_attributes: { cancel_at_period_end: true } },
    })
    expect(notifySubscriptionEnding).not.toHaveBeenCalled()
  })
})

describe('events that arrive late', () => {
  it('records how the subscription is now, not how the event described it', async () => {
    const now = sub({ status: 'canceled' })
    retrieve.mockResolvedValue(now)
    await deliver({ type: 'customer.subscription.updated', data: { object: sub({ status: 'active' }), previous_attributes: {} } })
    expect(upsertSubscriptionFromStripe).toHaveBeenCalledWith(now)
  })

  it('asks Stripe to deliver it again if Stripe itself could not be reached', async () => {
    retrieve.mockRejectedValue(new Error('network'))
    expect(await deliver({ type: 'customer.subscription.updated', data: { object: sub(), previous_attributes: {} } })).toBe(500)
  })
})

describe('payment failed', () => {
  const invoice = {
    id: 'in_1',
    amount_due: 100000,
    currency: 'usd',
    attempt_count: 2,
    hosted_invoice_url: 'https://invoice.stripe.com/i/abc',
    parent: { subscription_details: { subscription: 'sub_1' } },
  }

  it('tells the team, with the invoice details', async () => {
    const status = await deliver({ type: 'invoice.payment_failed', data: { object: invoice } })
    expect(status).toBe(200)
    expect(notifyPaymentFailed).toHaveBeenCalledWith({
      stripeSubscriptionId: 'sub_1',
      invoiceId: 'in_1',
      amountCents: 100000,
      currency: 'usd',
      attemptCount: 2,
      hostedInvoiceUrl: 'https://invoice.stripe.com/i/abc',
    })
  })

  it('an invoice that is not tied to a subscription does not', async () => {
    await deliver({ type: 'invoice.payment_failed', data: { object: { ...invoice, parent: null } } })
    expect(notifyPaymentFailed).not.toHaveBeenCalled()
  })
})

describe('new agency signup', () => {
  const session = {
    mode: 'subscription',
    metadata: { signup: 'true', agency_name: 'Digitac', owner_name: 'Rylie', owner_email: 'r@d.example', price_id: 'price_1' },
  }

  it('tells the team once the agency has been created', async () => {
    provision.mockResolvedValue({ agencyId: 'ag-1', priceId: 'price_1', kind: 'managed' })
    await deliver({ type: 'checkout.session.completed', data: { object: session } })
    expect(notifyNewAgency).toHaveBeenCalledWith({
      agencyId: 'ag-1',
      agencyName: 'Digitac',
      ownerName: 'Rylie',
      ownerEmail: 'r@d.example',
      priceId: 'price_1',
    })
  })

  it('says nothing if provisioning did not produce an agency', async () => {
    provision.mockResolvedValue(null)
    await deliver({ type: 'checkout.session.completed', data: { object: session } })
    expect(notifyNewAgency).not.toHaveBeenCalled()
  })
})

describe('Stripe always gets a normal answer', () => {
  it('replies 200 before any email work runs, and a failing email cannot change that', async () => {
    notifyPaymentFailed.mockRejectedValueOnce(new Error('mail service down'))
    stripeEvent = {
      type: 'invoice.payment_failed',
      data: { object: { id: 'in_9', amount_due: 5, currency: 'usd', parent: { subscription_details: { subscription: 'sub_1' } } } },
    }
    const res = await POST(
      new NextRequest('https://platform.example.com/api/stripe/webhook', {
        method: 'POST',
        body: '{}',
        headers: { 'stripe-signature': 'sig' },
      })
    )
    expect(res.status).toBe(200)
    expect(notifyPaymentFailed).not.toHaveBeenCalled() // queued, not yet run
    expect(afterTasks).toHaveLength(1)
  })
})
