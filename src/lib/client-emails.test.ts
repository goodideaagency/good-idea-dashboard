import { beforeEach, describe, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({ rows: [] as object[], updates: [] as [string, object][], args: [] as unknown[] }))
vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => ({
    rpc: async (_: string, args: unknown) => { state.args.push(args); return { data: state.rows, error: null } },
    from: () => ({ update: (v: object) => ({ eq: async (_: string, id: string) => { state.updates.push([id, v]); return { error: null } } }) }),
  }),
}))
import { sendClientEmails } from './client-emails'

const row = (id: string, over = {}) => ({ notification_id: id, email: `${id}@example.com`, subject: 'S', details: ['One'], url: '/dashboard/projects/p', ...over })

describe('sendClientEmails', () => {
  const fetchMock = vi.fn()
  beforeEach(() => {
    state.rows = []; state.updates = []; state.args = []
    fetchMock.mockReset()
    vi.stubGlobal('fetch', fetchMock)
    vi.stubEnv('RESEND_API_KEY', 'test'); vi.stubEnv('RESEND_FROM_EMAIL', 'n@example.com')
    vi.spyOn(console, 'error').mockImplementation(() => {})
  })
  it('releases a refused email for another try and finishes an accepted one', async () => {
    state.rows = [row('a'), row('b')]
    fetchMock.mockResolvedValueOnce({ ok: false, status: 500, text: async () => '' }).mockResolvedValueOnce({ ok: true })
    expect(await sendClientEmails('batch')).toEqual({ sent: 1, failed: 1 })
    expect(state.args).toEqual([{ p_batch: 'batch' }])
    expect(state.updates).toEqual([['a', { claimed_at: null }], ['b', { done_at: expect.any(String) }]])
  })
  it('treats a lost connection as not sent, and repeats with the same key', async () => {
    state.rows = [row('a')]
    fetchMock.mockRejectedValueOnce(new Error('network')).mockResolvedValueOnce({ ok: true })
    expect(await sendClientEmails()).toEqual({ sent: 0, failed: 1 })
    expect(await sendClientEmails()).toEqual({ sent: 1, failed: 0 })
    expect(fetchMock.mock.calls.map((c) => c[1].headers['Idempotency-Key'])).toEqual(['client-a', 'client-a'])
  })
  it('leaves the queue alone when email is not set up', async () => {
    vi.stubEnv('RESEND_API_KEY', '')
    await sendClientEmails()
    expect(state.args).toEqual([])
  })
})
