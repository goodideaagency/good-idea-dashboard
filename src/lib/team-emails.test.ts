import { beforeEach, describe, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({ rows: [] as object[], done: [] as string[][], claims: 0 }))
vi.mock('next/server', () => ({ after: () => {} }))
vi.mock('@/lib/admin-notify', () => ({ getAdminRecipients: async () => ['owner@example.com'] }))
vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => ({
    rpc: async () => { state.claims++; return { data: state.rows, error: null } },
    from: () => ({ update: () => ({ in: async (_: string, ids: string[]) => { state.done.push(ids); return { error: null } } }) }),
  }),
}))
import { sendTeamEmails } from './team-emails'

const row = (id: string, over = {}) => ({
  notification_id: id, user_id: id, email: `${id}@example.com`, team_type: 'comment', title: 'T', body: null, url: '/team/projects/p',
  project_id: 'p', source_id: null, account_name: 'A', agency_name: 'G', ...over,
})

describe('sendTeamEmails', () => {
  const fetchMock = vi.fn()
  beforeEach(() => {
    state.rows = []; state.done = []; state.claims = 0
    fetchMock.mockReset()
    vi.stubGlobal('fetch', fetchMock)
    vi.stubEnv('RESEND_API_KEY', 'test'); vi.stubEnv('RESEND_FROM_EMAIL', 'n@example.com')
    vi.spyOn(console, 'error').mockImplementation(() => {})
  })
  it('marks only what was really sent, so a failure is tried again', async () => {
    state.rows = [row('a'), row('b')]
    fetchMock.mockResolvedValueOnce({ ok: false, status: 500, text: async () => '' }).mockResolvedValueOnce({ ok: true })
    expect(await sendTeamEmails()).toEqual({ sent: 1, failed: 1 })
    expect(state.done).toEqual([['b']])
  })
  it('does not email an admin twice about a new order', async () => {
    state.rows = [row('x', { email: 'owner@example.com', team_type: 'request' })]
    expect(await sendTeamEmails()).toEqual({ sent: 0, failed: 0 })
    expect(fetchMock).not.toHaveBeenCalled()
    expect(state.done).toEqual([['x']])
  })
  it('leaves the queue alone when email is not set up', async () => {
    vi.stubEnv('RESEND_API_KEY', '')
    await sendTeamEmails()
    expect(state.claims).toBe(0)
  })
})
