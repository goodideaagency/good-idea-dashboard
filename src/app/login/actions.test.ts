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

let signInError: { message: string } | null = null
let userEmail = 'person@agency.example'
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: {
      signInWithPassword: async () => ({ error: signInError }),
      getUser: async () => ({ data: { user: { email: userEmail } } }),
    },
  }),
}))
const adminEmail = 'boss@itsgoodidea.example'
vi.mock('@/lib/admin-auth', () => ({ isAdmin: async (e?: string) => e === adminEmail }))
let onTeam = false
vi.mock('@/lib/team-staff', () => ({ isActiveStaff: async () => onTeam }))

import { login } from './actions'

beforeEach(() => {
  signInError = null
  userEmail = 'person@agency.example'
  onTeam = false
})

function form(fields: Record<string, string>) {
  const f = new FormData()
  f.set('email', 'x@y.example')
  f.set('password', 'pw')
  for (const [k, v] of Object.entries(fields)) f.set(k, v)
  return f
}
async function destination(fields: Record<string, string>) {
  try {
    await login(form(fields))
  } catch (e) {
    if (e instanceof Redirected) return e.to
    throw e
  }
  return null
}

describe('login: where a person lands after signing in', () => {
  it('goes back to the project they were headed to', async () => {
    expect(await destination({ next: '/dashboard/projects/abc' })).toBe('/dashboard/projects/abc')
  })

  it('falls back to the dashboard when there is no destination', async () => {
    expect(await destination({})).toBe('/dashboard')
  })

  it('ignores a destination that leaves the signed-in area', async () => {
    for (const evil of ['https://evil.example', '//evil.example', '/\\evil.example', '/admin', '/login']) {
      expect(await destination({ next: evil })).toBe('/dashboard')
    }
  })

  it('admins still land in the admin area, whatever the destination says', async () => {
    userEmail = 'boss@itsgoodidea.example'
    expect(await destination({ next: '/dashboard/projects/abc' })).toBe('/admin')
  })

  it('our own team lands in the team workspace', async () => {
    onTeam = true
    userEmail = 'boss@itsgoodidea.example'
    expect(await destination({ next: '/dashboard/projects/abc' })).toBe('/team')
  })

  it('a wrong password returns to login and keeps the destination', async () => {
    signInError = { message: 'Invalid login credentials' }
    const to = (await destination({ next: '/dashboard/projects/abc' }))!
    const url = new URL(to, 'https://x.example')
    expect(url.pathname).toBe('/login')
    expect(url.searchParams.get('error')).toBe('Invalid login credentials')
    expect(url.searchParams.get('next')).toBe('/dashboard/projects/abc')
  })

  it('a wrong password with a bad destination does not carry it forward', async () => {
    signInError = { message: 'Invalid login credentials' }
    const to = (await destination({ next: 'https://evil.example' }))!
    expect(new URL(to, 'https://x.example').searchParams.has('next')).toBe(false)
  })
})
