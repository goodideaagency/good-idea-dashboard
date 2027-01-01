import { describe, it, expect, vi, beforeEach } from 'vitest'

type Row = { key: string; project_id: string | null; claimed_at: string }
let rows: Row[] = []
let down = false
vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => ({
    from: () => {
      const query = (apply: (r: Row) => void, drop = false) => {
        const tests: ((r: Row) => boolean)[] = []
        const run = () => {
          const hit = rows.filter((r) => tests.every((t) => t(r)))
          hit.forEach(apply)
          if (drop) rows = rows.filter((r) => !hit.includes(r))
          return { data: hit, error: null }
        }
        const b = {
          eq: (c: keyof Row, v: unknown) => (tests.push((r) => r[c] === v), b),
          is: (c: keyof Row, v: unknown) => (tests.push((r) => r[c] === v), b),
          select: () => b,
          maybeSingle: async () => ({ data: run().data[0] ?? null }),
          then: (ok: (v: unknown) => void) => ok(run()),
        }
        return b
      }
      return {
        insert: async ({ key }: { key: string }) => {
          if (down) return { error: { code: '42P01', message: 'missing' } }
          if (rows.some((r) => r.key === key)) return { error: { code: '23505', message: 'duplicate' } }
          rows.push({ key, project_id: null, claimed_at: new Date().toISOString() })
          return { error: null }
        },
        select: () => query(() => {}),
        update: (v: Partial<Row>) => query((r) => void Object.assign(r, v)),
        delete: () => query(() => {}, true),
      }
    },
  }),
}))

import { claimOrder, finishOrder, orderKey, releaseOrder } from './order-once'

const fast = { tries: 20, waitMs: 2 }
beforeEach(() => {
  rows = []
  down = false
})

describe('an order sent twice', () => {
  it('creates once, and the second send gets the first one\'s project', async () => {
    expect(await claimOrder('k', fast)).toEqual({ state: 'mine' })
    const second = claimOrder('k', fast)
    await finishOrder('k', 'p1')
    expect(await second).toEqual({ state: 'done', projectId: 'p1' })
  })
  it('can be sent again after a failure', async () => {
    await claimOrder('k', fast)
    await releaseOrder('k')
    expect(await claimOrder('k', fast)).toEqual({ state: 'mine' })
  })
  it('does not release an order that finished', async () => {
    await claimOrder('k', fast)
    await finishOrder('k', 'p1')
    await releaseOrder('k')
    expect(await claimOrder('k', fast)).toEqual({ state: 'done', projectId: 'p1' })
  })
  it('says busy rather than creating a second one', async () => {
    await claimOrder('k', fast)
    expect(await claimOrder('k', { tries: 3, waitMs: 1 })).toEqual({ state: 'busy' })
  })
  it('takes over a claim abandoned long ago', async () => {
    rows = [{ key: 'k', project_id: null, claimed_at: new Date(Date.now() - 6 * 60 * 1000).toISOString() }]
    expect(await claimOrder('k', fast)).toEqual({ state: 'mine' })
  })
  it('never blocks an order if the check itself is down', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    down = true
    expect(await claimOrder('k', fast)).toEqual({ state: 'mine' })
  })
})

describe('orderKey', () => {
  const form = (answer: string, opened = '1') => {
    const f = new FormData()
    f.set('opened', opened)
    f.set('field_a', answer)
    return f
  }
  it('is the same only for the same person, form opening and answers', () => {
    const k = orderKey('u', form('x'))
    expect(orderKey('u', form('x'))).toBe(k)
    expect(orderKey('u', form('y'))).not.toBe(k)
    expect(orderKey('u', form('x', '2'))).not.toBe(k)
    expect(orderKey('v', form('x'))).not.toBe(k)
  })
})
