import { describe, it, expect, vi, beforeEach } from 'vitest'
import type Stripe from 'stripe'

const upsert = vi.fn<(row: unknown, opts: unknown) => Promise<{ error: { message: string } | null }>>(async () => ({ error: null }))
vi.mock('@/lib/stripe', () => ({ stripe: {} }))
vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => ({
    from: () => ({
      upsert,
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { id: 'row-1' } }) }) }),
    }),
  }),
}))

import { isOfferedTo, recordPaidProject } from './paid-projects'

const session = (over: Record<string, unknown> = {}) =>
  ({
    id: 'cs_1',
    mode: 'payment',
    status: 'complete',
    payment_status: 'paid',
    amount_total: 100000,
    metadata: { paid_project: 'ppc-account-setup-paid', price_id: 'price_x', agency_id: 'a', account_id: 'c' },
    ...over,
  }) as unknown as Stripe.Checkout.Session

beforeEach(() => upsert.mockClear())

describe('who may buy a dollar project', () => {
  it('is hidden unless switched on', () => {
    expect(isOfferedTo({}, 'Digitac')).toBe(false)
    expect(isOfferedTo(undefined, 'Digitac')).toBe(false)
  })

  it('can be limited to named agencies, ignoring case and spaces', () => {
    const meta = { billing_agency: 'Other Co,  digitac ' }
    expect(isOfferedTo(meta, 'Digitac')).toBe(true)
    expect(isOfferedTo(meta, 'Pixan')).toBe(false)
  })

  it('can be shown to everyone', () => {
    expect(isOfferedTo({ billing_visible: 'true' }, 'Anyone')).toBe(true)
  })
})

describe('recording a paid project', () => {
  it('records a paid checkout once per session', async () => {
    await expect(recordPaidProject(session())).resolves.toEqual({ id: 'row-1' })
    expect(upsert).toHaveBeenCalledWith(
      expect.objectContaining({ stripe_session_id: 'cs_1', amount_cents: 100000, account_id: 'c' }),
      { onConflict: 'stripe_session_id', ignoreDuplicates: true }
    )
  })

  it('accepts a 100%-off code', async () => {
    await recordPaidProject(session({ payment_status: 'no_payment_required', amount_total: 0 }))
    expect(upsert).toHaveBeenCalledOnce()
  })

  it.each([
    ['unpaid', { payment_status: 'unpaid' }],
    ['not finished', { status: 'open' }],
    ['a subscription', { mode: 'subscription' }],
    ['a credit top-up', { metadata: { credit_topup: 'true' } }],
  ])('ignores a checkout that is %s', async (_label, over) => {
    await expect(recordPaidProject(session(over))).resolves.toBeNull()
    expect(upsert).not.toHaveBeenCalled()
  })

  it('fails loudly if the payment cannot be saved, so Stripe retries', async () => {
    upsert.mockResolvedValueOnce({ error: { message: 'no table' } })
    await expect(recordPaidProject(session())).rejects.toThrow('no table')
  })
})
