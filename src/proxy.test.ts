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

  it('an admin page goes to the admin login with that page as "next"', async () => {
    const loc = location(await go('/admin/accounts/3f2c'))
    expect(loc.pathname).toBe('/admin/login')
    expect(loc.searchParams.get('next')).toBe('/admin/accounts/3f2c')
  })

  it('keeps the query string of the admin page they wanted', async () => {
    const loc = location(await go('/admin/agencies/ab12?tab=credits'))
    expect(loc.searchParams.get('next')).toBe('/admin/agencies/ab12?tab=credits')
  })

  it('the admin home remembers its destination too', async () => {
    const loc = location(await go('/admin'))
    expect(loc.pathname).toBe('/admin/login')
    expect(loc.searchParams.get('next')).toBe('/admin')
  })

  it('a team page goes to the team login with that page as "next"', async () => {
    const loc = location(await go('/team/projects/3f2c?tab=notes'))
    expect(loc.pathname).toBe('/team/login')
    expect(loc.searchParams.get('next')).toBe('/team/projects/3f2c?tab=notes')
  })

  it('the team home remembers its destination, and the team login stays reachable', async () => {
    const loc = location(await go('/team'))
    expect(loc.pathname).toBe('/team/login')
    expect(loc.searchParams.get('next')).toBe('/team')
    const res = await go('/team/login')
    expect(res.status).toBe(200)
  })

  it('a path that only starts with the letters "team" is not part of the team area', async () => {
    const res = await go('/teammates')
    expect(res.status).toBe(200)
  })

  it('an admin page never sends the visitor to the agency login, or the reverse', async () => {
    expect(location(await go('/admin/agencies')).pathname).toBe('/admin/login')
    expect(location(await go('/dashboard')).pathname).toBe('/login')
  })

  it('a stray ?next= on the requested page stays inside the page they asked for', async () => {
    // The requested page itself is remembered, query and all; the value in its
    // query is just text on that page and is never followed anywhere.
    const loc = location(await go('/admin?next=https://evil.example'))
    expect(loc.pathname).toBe('/admin/login')
    expect(loc.searchParams.get('next')).toBe('/admin?next=https://evil.example')
    expect(new URL(loc.searchParams.get('next')!, 'https://platform.example.com').origin).toBe(
      'https://platform.example.com'
    )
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
