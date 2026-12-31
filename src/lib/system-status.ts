import { runChecksByKey, type CheckResult } from '@/lib/health'
import { createAdminClient } from '@/lib/supabase/admin'

export type ConnectionState = 'working' | 'broken' | 'unset'
export type Connection = { name: string; provider: string; state: ConnectionState }

const CONNECTIONS: [check: string, name: string, provider: string][] = [
  ['supabase', 'Database', 'Supabase'],
  ['storage', 'File storage', 'Supabase'],
  ['stripe-key', 'Payments', 'Stripe'],
  ['stripe-webhook', 'Payment updates', 'Stripe'],
  ['resend', 'Email', 'Resend'],
  ['qstash', 'Background jobs', 'QStash'],
]

// A missing setting (staging has no email keys, so it cannot email anyone) is not a fault.
export function stateOf(result: Pick<CheckResult, 'ok' | 'detail'> | undefined): ConnectionState {
  if (result?.ok) return 'working'
  return result && /^[A-Z0-9_]+ is not set$/.test(result.detail) ? 'unset' : 'broken'
}

export async function checkConnections(): Promise<Connection[]> {
  const results = await runChecksByKey(
    CONNECTIONS.map(([check]) => check),
    [
      {
        key: 'storage',
        label: 'Supabase file storage',
        run: async () => {
          const { error } = await createAdminClient().storage.listBuckets()
          if (error) throw new Error(error.message)
          return 'storage answered'
        },
      },
    ]
  )
  return CONNECTIONS.map(([check, name, provider]) => {
    const result = results.find((r) => r.key === check)
    const state = stateOf(result)
    if (state === 'broken') console.error(`system check ${check}: ${result?.detail ?? 'did not run'}`)
    return { name, provider, state }
  })
}
