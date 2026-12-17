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
let userEmail = 'boss@itsgoodidea.example'
const signOut = vi.fn(async () => {})
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: {
      signInWithPassword: async () => ({ error: signInError }),
      getUser: async () => ({ data: { user: { email: userEmail } } }),
      signOut,
    },
  }),
}))
const adminEmail = 'boss@itsgoodidea.example'
vi.mock('@/lib/admin-auth', () => ({ isAdmin: async (e?: string) => e === adminEmail }))

import { adminLogin } from './actions'

beforeEach(() => {
  signInError = null
  userEmail = 'boss@itsgoodidea.example'
  signOut.mockClear()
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
    await adminLogin(form(fields))
  } catch (e) {
    if (e instanceof Redirected) return e.to
    throw e
  }
  return null
}
const parse = (to: string) => new URL(to, 'https://x.example')

describe('admin login: where an admin lands after signing in', () => {
  it('goes back to the admin page they were headed to', async () => {
    expect(await destination({ next: '/admin/accounts/3f2c' })).toBe('/admin/accounts/3f2c')
    expect(await destination({ next: '/admin/agencies/ab12?tab=credits' })).toBe('/admin/agencies/ab12?tab=credits')
  })

  it('falls back to the admin home when there is no destination', async () => {
    expect(await destination({})).toBe('/admin')
  })

  it('ignores a destination that leaves the admin area', async () => {
    for (const evil of [
      'https://evil.example',
      '//evil.example',
      '/\\evil.example',
      '/dashboard/projects/abc',
      '/login',
      '/admin/login',
      '/admin/../dashboard',
    ]) {
      expect(await destination({ next: evil })).toBe('/admin')
    }
  })
})

describe('admin login: failures keep the destination so a retry still lands there', () => {
  it('a wrong password returns to the admin login and keeps the destination', async () => {
    signInError = { message: 'Invalid login credentials' }
    const url = parse((await destination({ next: '/admin/accounts/3f2c' }))!)
    expect(url.pathname).toBe('/admin/login')
    expect(url.searchParams.get('error')).toBe('Invalid login credentials')
    expect(url.searchParams.get('next')).toBe('/admin/accounts/3f2c')
  })

  it('a wrong password with a bad destination does not carry it forward', async () => {
    signInError = { message: 'Invalid login credentials' }
    const url = parse((await destination({ next: 'https://evil.example' }))!)
    expect(url.searchParams.has('next')).toBe(false)
  })

  it('an account that is not an admin is signed out, refused, and the destination kept', async () => {
    userEmail = 'person@agency.example'
    const url = parse((await destination({ next: '/admin/accounts/3f2c' }))!)
    expect(signOut).toHaveBeenCalledTimes(1)
    expect(url.pathname).toBe('/admin/login')
    expect(url.searchParams.get('error')).toBe('That account does not have admin access.')
    expect(url.searchParams.get('next')).toBe('/admin/accounts/3f2c')
  })

  it('a non-admin is never sent to the page they asked for', async () => {
    userEmail = 'person@agency.example'
    const to = (await destination({ next: '/admin/accounts/3f2c' }))!
    expect(parse(to).pathname).not.toBe('/admin/accounts/3f2c')
  })
})
