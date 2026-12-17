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

let user: { email: string } | null = { email: 'person@agency.example' }
let updateError: { message: string } | null = null
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: {
      getUser: async () => ({ data: { user } }),
      updateUser: async () => ({ error: updateError }),
    },
  }),
}))

import { setPassword } from './actions'

beforeEach(() => {
  user = { email: 'person@agency.example' }
  updateError = null
})

function form(fields: Record<string, string>) {
  const f = new FormData()
  f.set('password', 'a-good-password')
  for (const [k, v] of Object.entries(fields)) f.set(k, v)
  return f
}
async function destination(fields: Record<string, string>) {
  try {
    await setPassword(form(fields))
  } catch (e) {
    if (e instanceof Redirected) return e.to
    throw e
  }
  return null
}
const parse = (to: string) => new URL(to, 'https://x.example')

describe('set password: where a person lands afterwards', () => {
  it('goes on to the page the link carried', async () => {
    const next = '/dashboard/onboarding/new-client?price_id=price_1AbC'
    expect(await destination({ next })).toBe(next)
  })

  it('goes to the dashboard when there is no destination', async () => {
    expect(await destination({})).toBe('/dashboard')
  })

  it('never follows a destination that leaves the dashboard', async () => {
    for (const evil of ['https://evil.example', '//evil.example', '/\\evil.example', '/admin', 'javascript:alert(1)']) {
      expect(await destination({ next: evil })).toBe('/dashboard')
    }
  })

  it('a too-short password comes back to the form with the (checked) destination kept', async () => {
    const url = parse((await destination({ password: 'short', next: '/dashboard/projects/abc' }))!)
    expect(url.pathname).toBe('/set-password')
    expect(url.searchParams.get('next')).toBe('/dashboard/projects/abc')
    expect(url.searchParams.get('error')).toBe('Password must be at least 8 characters.')
  })

  it('a too-short password with a bad destination does not carry the bad one forward', async () => {
    const url = parse((await destination({ password: 'short', next: 'https://evil.example' }))!)
    expect(url.searchParams.get('next')).toBe('/dashboard')
  })

  it('a rejected password change also keeps only a checked destination', async () => {
    updateError = { message: 'Password is too common' }
    const url = parse((await destination({ next: '//evil.example' }))!)
    expect(url.searchParams.get('next')).toBe('/dashboard')
    expect(url.searchParams.get('error')).toBe('Password is too common')
  })

  it('a signed-out visitor is sent to login, whatever the destination says', async () => {
    user = null
    const url = parse((await destination({ next: '/dashboard/projects/abc' }))!)
    expect(url.pathname).toBe('/login')
  })
})
