import { beforeEach, describe, expect, it, vi } from 'vitest'

// Plan changes and top-ups must only accept what the page offers, whatever a
// tampered request sends.
const change = vi.fn()
const createSession = vi.fn(async () => ({ url: 'https://checkout.test' }))

vi.mock('next/navigation', () => ({
  redirect: (to: string) => {
    throw new Error(`redirect:${to}`)
  },
}))
vi.mock('next/cache', () => ({ revalidatePath: () => {} }))
vi.mock('next/headers', () => ({ headers: async () => new Map([['origin', 'http://test']]) }))
vi.mock('@/lib/stripe', () => ({ stripe: { checkout: { sessions: { create: createSession } } } }))
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: 'u1', email: 'a@b.test' } } }) },
    from: () => ({
      select: () => ({
        eq: () => ({ maybeSingle: async () => ({ data: { agency_id: 'ag1', agencies: { name: 'Agency' } } }) }),
      }),
    }),
  }),
}))
vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => ({
    from: () => ({
      select: () => ({ eq: () => ({ single: async () => ({ data: { id: 'ag1', name: 'Agency', stripe_customer_id: 'cus_1' } }) }) }),
    }),
  }),
}))
vi.mock('@/lib/subscriptions', () => ({
  ensureAgencyStripeCustomer: async () => 'cus_1',
  setSubscriptionCancelation: async () => {},
  changeSubscriptionPrice: change,
}))
vi.mock('@/lib/credits', () => ({
  agencyIsCreditEligible: async () => true,
  getActiveCreditSubscription: async () => ({ stripeSubscriptionId: 'sub_1', priceId: 'plan_10' }),
  listCreditTopupProducts: async () => [{ priceId: 'topup_5' }],
}))
vi.mock('@/lib/plans', () => ({
  listPlansForAgency: async () => [
    { id: 'plan_10', creditsPerCycle: 10 },
    { id: 'plan_20', creditsPerCycle: 20 },
    { id: 'managed', creditsPerCycle: 0 },
  ],
}))

const { buyCreditTopup, switchCreditPlan } = await import('./actions')
const form = (name: string, value: string) => {
  const f = new FormData()
  f.set(name, value)
  return f
}

beforeEach(() => {
  change.mockClear()
  createSession.mockClear()
})

describe('switchCreditPlan', () => {
  it('moves to a credit plan this agency is offered', async () => {
    await expect(switchCreditPlan(form('price_id', 'plan_20'))).rejects.toThrow('redirect:/dashboard/credits')
    expect(change).toHaveBeenCalledWith('sub_1', 'plan_20')
  })
  it.each(['managed', 'another_agencys_plan', 'plan_10', ''])('refuses %j', async (id) => {
    await expect(switchCreditPlan(form('price_id', id))).rejects.toThrow('redirect:/dashboard/credits/change-plan')
    expect(change).not.toHaveBeenCalled()
  })
})

describe('buyCreditTopup', () => {
  it('sends a real top-up to checkout', async () => {
    await expect(buyCreditTopup(form('priceId', 'topup_5'))).rejects.toThrow('redirect:https://checkout.test')
  })
  it.each(['plan_20', 'anything', ''])('never takes payment for %j', async (id) => {
    await expect(buyCreditTopup(form('priceId', id))).rejects.toThrow('redirect:/dashboard/credits')
    expect(createSession).not.toHaveBeenCalled()
  })
})
