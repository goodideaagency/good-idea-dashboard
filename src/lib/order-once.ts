import { createHash } from 'node:crypto'
import { createAdminClient } from '@/lib/supabase/admin'

// Makes sure one order creates one project, however many times its form is sent.

// A claim whose server died part way through can be taken over after this long.
const CLAIM_EXPIRES_MS = 5 * 60 * 1000

export type OrderClaim = { state: 'mine' } | { state: 'done'; projectId: string } | { state: 'busy' }

// The same form, opened once and sent twice with the same answers. Changed answers, or a form opened
// again, are a new order.
export function orderKey(userId: string, formData: FormData): string {
  const hash = createHash('sha256').update(userId)
  for (const [name, value] of formData.entries()) {
    if (name.startsWith('$ACTION')) continue
    hash.update(JSON.stringify([name, value instanceof File ? [value.name, value.size] : value]))
  }
  return `form:${hash.digest('hex')}`
}

export async function claimOrder(key: string, { tries = 20, waitMs = 1000 } = {}): Promise<OrderClaim> {
  const admin = createAdminClient()
  for (let i = 0; i < tries; i++) {
    const { error } = await admin.from('order_submissions').insert({ key })
    if (!error) return { state: 'mine' }
    if (error.code !== '23505') {
      // Never turn an order away because of this safety check.
      console.error('order_submissions unavailable:', error.message)
      return { state: 'mine' }
    }
    const { data: row } = await admin.from('order_submissions').select('project_id, claimed_at').eq('key', key).maybeSingle()
    if (row?.project_id) return { state: 'done', projectId: row.project_id as string }
    if (row && Date.now() - Date.parse(row.claimed_at as string) > CLAIM_EXPIRES_MS) {
      const { data: taken } = await admin
        .from('order_submissions')
        .update({ claimed_at: new Date().toISOString() })
        .eq('key', key)
        .eq('claimed_at', row.claimed_at)
        .is('project_id', null)
        .select('key')
      if (taken?.length) return { state: 'mine' }
    }
    // The first send is still working, or just gave up (then the next insert succeeds).
    await new Promise((r) => setTimeout(r, waitMs))
  }
  return { state: 'busy' }
}

export async function finishOrder(key: string, projectId: string): Promise<void> {
  const { error } = await createAdminClient().from('order_submissions').update({ project_id: projectId }).eq('key', key)
  if (error) console.error('could not record the finished order:', error.message)
}

// The order failed: let the same form be sent again.
export async function releaseOrder(key: string): Promise<void> {
  await createAdminClient().from('order_submissions').delete().eq('key', key).is('project_id', null)
}
