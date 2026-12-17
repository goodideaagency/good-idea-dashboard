import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

// Supabase is replaced: each test decides whether the one-time token is good.
let otpError: { message: string } | null = null
const verifyOtp = vi.fn(async () => ({ error: otpError }))
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => ({ auth: { verifyOtp } }) }))

import { GET } from './route'

beforeEach(() => {
  otpError = null
  verifyOtp.mockClear()
})

const ORIGIN = 'https://platform.example.com'
async function follow(params: Record<string, string>) {
  const url = new URL('/auth/confirm', ORIGIN)
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v)
  const res = await GET(new NextRequest(url))
  const loc = new URL(res.headers.get('location')!)
  return { status: res.status, origin: loc.origin, where: loc.pathname + loc.search }
}
const good = { token_hash: 'abc', type: 'invite' }

describe('email links: where a person lands after the one-time token signs them in', () => {
  it('an admin invite goes to the set-password page', async () => {
    const r = await follow({ ...good, next: '/set-password' })
    expect(r.origin).toBe(ORIGIN)
    expect(r.where).toBe('/set-password')
  })

  it('the signup link keeps the destination it carries inside set-password', async () => {
    // Built exactly the way src/app/signup/return/route.ts builds it.
    const next = `/set-password?next=${encodeURIComponent('/dashboard/onboarding/new-client?price_id=price_1AbC')}`
    const r = await follow({ ...good, type: 'magiclink', next })
    expect(r.origin).toBe(ORIGIN)
    expect(r.where).toBe(next)
  })

  it('no destination goes to the dashboard', async () => {
    expect((await follow(good)).where).toBe('/dashboard')
  })

  it('a dashboard page is allowed', async () => {
    expect((await follow({ ...good, next: '/dashboard/projects/abc' })).where).toBe('/dashboard/projects/abc')
  })
})

describe('email links can never send a person to another site', () => {
  it.each([
    ['another site', 'https://evil.example/phish'],
    ['protocol-relative', '//evil.example'],
    ['backslash trick', '/\\evil.example'],
    ['javascript url', 'javascript:alert(1)'],
    ['the admin area', '/admin'],
    ['climbing out', '/set-password/../admin'],
  ])('%s falls back to the dashboard on this site', async (_label, next) => {
    const r = await follow({ ...good, next })
    expect(r.origin).toBe(ORIGIN)
    expect(r.where).toBe('/dashboard')
  })
})

describe('a bad token is never helped by the destination', () => {
  it('an expired token goes to login with an error, whatever next says', async () => {
    otpError = { message: 'expired' }
    for (const next of ['/set-password', 'https://evil.example']) {
      const r = await follow({ ...good, next })
      expect(r.origin).toBe(ORIGIN)
      expect(r.where.startsWith('/login?error=')).toBe(true)
    }
  })

  it('a link with no token goes to login with an error', async () => {
    const r = await follow({ next: '/set-password' })
    expect(verifyOtp).not.toHaveBeenCalled()
    expect(r.where.startsWith('/login?error=')).toBe(true)
  })
})
