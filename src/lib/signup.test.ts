import { describe, it, expect, vi, beforeEach } from 'vitest'
import type Stripe from 'stripe'

// A tiny stand-in for the two tables and the login service.
const db = { agencies: [] as { id: string; customer: string }[], owners: new Set<string>(), insertError: null as null | { code: string; message: string } }
const invite = vi.fn(async (a: { options: { data: { agency_id: string } } }) => {
  db.owners.add(a.options.data.agency_id)
  return { error: null as null | { code?: string; message: string } }
})
// Both callers look before either has written, as happens when they arrive together.
let lookups = 0
vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => ({
    auth: { admin: { generateLink: invite } },
    from: (table: string) =>
      table === 'agency_users'
        ? { select: () => ({ eq: async (_: string, id: string) => ({ count: db.owners.has(id) ? 1 : 0 }) }) }
        : {
            select: () => ({
              eq: (_: string, customer: string) => ({
                maybeSingle: async () => {
                  const seen = lookups++ < 2 ? undefined : db.agencies.find((a) => a.customer === customer)
                  return { data: seen ? { id: seen.id } : null }
                },
              }),
            }),
            insert: (row: { stripe_customer_id: string }) => ({
              select: () => ({
                single: async () => {
                  if (db.insertError) return { data: null, error: db.insertError }
                  if (db.agencies.some((a) => a.customer === row.stripe_customer_id)) return { data: null, error: { code: '23505', message: 'duplicate' } }
                  const made = { id: `ag-${db.agencies.length + 1}`, customer: row.stripe_customer_id }
                  db.agencies.push(made)
                  return { data: { id: made.id }, error: null }
                },
              }),
            }),
          },
  }),
}))
vi.mock('@/lib/stripe', () => ({ stripe: { subscriptions: { update: vi.fn(async () => ({})) }, customers: { update: vi.fn() } } }))
vi.mock('@/lib/subscriptions', () => ({ upsertSubscriptionFromStripe: vi.fn() }))
vi.mock('@/lib/service-catalog', () => ({ getManagedServiceByPriceId: () => undefined }))
vi.mock('@/lib/affiliates', () => ({ getAffiliateByCode: vi.fn() }))

import { provisionSignupAgency } from './signup'

const session = {
  customer: 'cus_1',
  subscription: 'sub_1',
  created: 1,
  metadata: { agency_name: 'Acme', owner_name: 'Jo', owner_email: 'jo@acme.example', price_id: 'price_1' },
} as unknown as Stripe.Checkout.Session

beforeEach(() => {
  lookups = 0
  db.agencies = []
  db.owners.clear()
  db.insertError = null
  invite.mockClear()
})

describe('a paid signup', () => {
  it('gives one agency, and a result to both, when the webhook and the return page arrive together', async () => {
    const [a, b] = await Promise.all([provisionSignupAgency(session), provisionSignupAgency(session)])
    expect(db.agencies).toHaveLength(1)
    expect(a?.agencyId).toBe('ag-1')
    expect(b?.agencyId).toBe('ag-1')
  })

  it('fails loudly if the agency cannot be created, so Stripe tries again', async () => {
    db.insertError = { code: '08006', message: 'connection lost' }
    await expect(provisionSignupAgency(session)).rejects.toThrow('connection lost')
  })

  it('creates the login on the next try if the first try could not', async () => {
    invite.mockResolvedValueOnce({ error: { message: 'timeout' } })
    await expect(provisionSignupAgency(session)).rejects.toThrow('timeout')
    await expect(provisionSignupAgency(session)).resolves.toMatchObject({ agencyId: 'ag-1' })
    expect(db.owners.has('ag-1')).toBe(true)
  })
})
