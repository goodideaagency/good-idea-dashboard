import { describe, it, expect, vi, beforeEach } from 'vitest'

// redirect() in Next works by throwing; mimic that so the code after it stops.
class Redirected extends Error {
  constructor(public to: string) {
    super(`redirect:${to}`)
  }
}
vi.mock('next/navigation', () => ({
  redirect: (to: string) => {
    throw new Redirected(to)
  },
}))
vi.mock('next/cache', () => ({ revalidatePath: () => {} }))
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({ auth: { getUser: async () => ({ data: { user: { id: 'u1', email: 'p@a.example' } } }) } }),
}))
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: () => ({}) }))
vi.mock('@/lib/clickup', () => ({ setClientProfileStatus: vi.fn(), listTaskSummariesForAccount: vi.fn() }))
vi.mock('@/lib/client-profile', () => ({ provisionClientProfile: vi.fn() }))
vi.mock('@/lib/subscriptions', () => ({ getCreditsPriceIds: async () => [] }))

import { createClientProfile } from './actions'

beforeEach(() => vi.clearAllMocks())

// An empty name is rejected before any database work, and the rejection sends
// the person back to the form carrying the destination they started from, so
// it shows exactly what the form decided to trust.
async function backToForm(next?: string) {
  const f = new FormData()
  f.set('name', '   ')
  if (next !== undefined) f.set('next', next)
  try {
    await createClientProfile(f)
  } catch (e) {
    if (e instanceof Redirected) return new URL(e.to, 'https://x.example')
    throw e
  }
  throw new Error('expected a redirect')
}

describe('new client form: the destination it carries', () => {
  it('keeps the service request form the person started from', async () => {
    const url = await backToForm('/dashboard/request/ppc-audit')
    expect(url.pathname).toBe('/dashboard/clients/new')
    expect(url.searchParams.get('next')).toBe('/dashboard/request/ppc-audit')
    expect(url.searchParams.get('error')).toBe('Please enter a client name.')
  })

  it('has no destination when none was given', async () => {
    expect((await backToForm()).searchParams.has('next')).toBe(false)
  })

  it('drops anything that leaves the dashboard', async () => {
    for (const evil of ['https://evil.example', '//evil.example', '/\\evil.example', '/admin', 'javascript:alert(1)']) {
      expect((await backToForm(evil)).searchParams.has('next')).toBe(false)
    }
  })
})
