import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

// The real Supabase client is replaced: each test decides whether a user is
// signed in. Nothing touches the network.
let signedInUser: { id: string } | null = null
vi.mock('@supabase/ssr', () => ({
  createServerClient: () => ({ auth: { getUser: async () => ({ data: { user: signedInUser } }) } }),
}))

import { proxy } from './proxy'

beforeEach(() => {
  process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://example.invalid'
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'anon'
  signedInUser = null
})

const go = (path: string) => proxy(new NextRequest(`https://platform.example.com${path}`))
const location = (res: Response) => new URL(res.headers.get('location')!)

describe('logged-out visitors are sent to log in, remembering where they were headed', () => {
  it('a project link goes to /login with the project as "next"', async () => {
    const res = await go('/dashboard/projects/1k61qura4qr')
    expect(res.status).toBe(307)
    const loc = location(res)
    expect(loc.pathname).toBe('/login')
    expect(loc.searchParams.get('next')).toBe('/dashboard/projects/1k61qura4qr')
  })

  it('keeps the query string of the page they wanted', async () => {
    const loc = location(await go('/dashboard/projects/abc?error=x'))
    expect(loc.searchParams.get('next')).toBe('/dashboard/projects/abc?error=x')
  })

  it('the dashboard itself also remembers its destination', async () => {
    const loc = location(await go('/dashboard'))
    expect(loc.pathname).toBe('/login')
    expect(loc.searchParams.get('next')).toBe('/dashboard')
  })

  it('the admin area still goes to the admin login, with no "next"', async () => {
    const loc = location(await go('/admin/agencies'))
    expect(loc.pathname).toBe('/admin/login')
    expect(loc.searchParams.has('next')).toBe(false)
  })

  it('a stray ?next= on the requested page is not trusted or copied', async () => {
    const loc = location(await go('/admin?next=https://evil.example'))
    expect(loc.pathname).toBe('/admin/login')
    expect(loc.searchParams.has('next')).toBe(false)
  })
})

describe('everything else is unchanged', () => {
  it('public pages are not redirected', async () => {
    expect((await go('/login')).headers.get('location')).toBeNull()
    expect((await go('/admin/login')).headers.get('location')).toBeNull()
    expect((await go('/signup')).headers.get('location')).toBeNull()
  })

  it('a signed-in visitor goes straight through', async () => {
    signedInUser = { id: 'u1' }
    const res = await go('/dashboard/projects/abc')
    expect(res.headers.get('location')).toBeNull()
  })

  it('a form submission (Server Action) is never redirected from the gate', async () => {
    const req = new NextRequest('https://platform.example.com/dashboard/projects/abc', {
      method: 'POST',
      headers: { 'next-action': 'abc123' },
    })
    expect((await proxy(req)).headers.get('location')).toBeNull()
  })
})
