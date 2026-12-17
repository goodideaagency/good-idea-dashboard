import { describe, it, expect, beforeEach, vi } from 'vitest'

// A tiny in-memory stand-in for the credit ledger. It follows the same
// contract as the real database functions (spend refuses to overdraw, grant
// adds a row) so these tests exercise the TypeScript decision logic -- the
// "how much do we charge or refund?" math -- without touching a real database.
// The SQL functions themselves are not covered here; see the foundation plan
// (they get tested against the staging database).

type Charge = { amount: number; clickup_task_id: string | null }
type Grant = { amount: number; source: string; clickup_task_id: string | null }

const ledger = {
  balance: 0,
  charges: [] as Charge[],
  grants: [] as Grant[],
  rpcCalls: [] as { name: string; args: Record<string, unknown> }[],
  rpcError: null as string | null,
}

function resetLedger(startingBalance: number) {
  ledger.balance = startingBalance
  ledger.charges = []
  ledger.grants = []
  ledger.rpcCalls = []
  ledger.rpcError = null
}

vi.mock('./supabase/admin', () => ({
  createAdminClient: () => ({
    from(table: string) {
      const rows = (table === 'credit_charges' ? ledger.charges : ledger.grants) as Record<string, unknown>[]
      const filters: [string, unknown][] = []
      const builder = {
        select() {
          return builder
        },
        eq(col: string, val: unknown) {
          filters.push([col, val])
          return builder
        },
        then(resolve: (v: { data: unknown[]; error: null }) => void) {
          resolve({ data: rows.filter((r) => filters.every(([c, v]) => r[c] === v)), error: null })
        },
      }
      return builder
    },
    async rpc(name: string, args: Record<string, unknown>) {
      ledger.rpcCalls.push({ name, args })
      if (ledger.rpcError) return { data: null, error: { message: ledger.rpcError } }
      if (name === 'spend_agency_credits') {
        const amount = args.p_amount as number
        if (ledger.balance < amount) return { data: false, error: null }
        ledger.balance -= amount
        ledger.charges.push({ amount, clickup_task_id: (args.p_clickup_task_id as string) ?? null })
        return { data: true, error: null }
      }
      if (name === 'grant_agency_credits') {
        const amount = args.p_amount as number
        ledger.balance += amount
        ledger.grants.push({
          amount,
          source: args.p_source as string,
          clickup_task_id: (args.p_clickup_task_id as string) ?? null,
        })
        return { data: null, error: null }
      }
      return { data: null, error: { message: `unexpected rpc ${name}` } }
    },
  }),
}))

vi.mock('./stripe', () => ({ stripe: {} }))
vi.mock('./subscriptions', () => ({ getCreditsPriceIds: vi.fn() }))

import {
  grantAgencyCredits,
  spendAgencyCredits,
  reconcileTaskCost,
  getAlreadyChargedForTask,
  isNeverExpiring,
} from './credits'

const AGENCY = 'agency-1'
const TASK = 'task-1'

beforeEach(() => resetLedger(20))

describe('reconcileTaskCost: turning a Credit Cost edit into a charge or refund', () => {
  it('charges the full cost the first time', async () => {
    const result = await reconcileTaskCost(AGENCY, null, TASK, 4)
    expect(result).toEqual({ ok: true })
    expect(ledger.balance).toBe(16)
    expect(await getAlreadyChargedForTask(TASK)).toBe(4)
  })

  it('charges only the difference when the cost goes up', async () => {
    await reconcileTaskCost(AGENCY, null, TASK, 4)
    await reconcileTaskCost(AGENCY, null, TASK, 7)
    expect(ledger.balance).toBe(13)
    expect(await getAlreadyChargedForTask(TASK)).toBe(7)
  })

  it('does nothing when the same cost is processed again (safe against repeated webhooks)', async () => {
    await reconcileTaskCost(AGENCY, null, TASK, 4)
    const callsBefore = ledger.rpcCalls.length
    const result = await reconcileTaskCost(AGENCY, null, TASK, 4)
    expect(result).toEqual({ ok: true })
    expect(ledger.rpcCalls.length).toBe(callsBefore)
    expect(ledger.balance).toBe(16)
  })

  it('refunds the difference, as a task_cost_decrease grant, when the cost goes down', async () => {
    await reconcileTaskCost(AGENCY, null, TASK, 7)
    await reconcileTaskCost(AGENCY, null, TASK, 5)
    expect(ledger.balance).toBe(15)
    expect(ledger.grants).toEqual([{ amount: 2, source: 'task_cost_decrease', clickup_task_id: TASK }])
    expect(await getAlreadyChargedForTask(TASK)).toBe(5)
  })

  it('does not under-charge when a cost is lowered and then raised again', async () => {
    // This exact sequence used to permanently under-charge the agency.
    await reconcileTaskCost(AGENCY, null, TASK, 7)
    await reconcileTaskCost(AGENCY, null, TASK, 5)
    await reconcileTaskCost(AGENCY, null, TASK, 7)
    expect(await getAlreadyChargedForTask(TASK)).toBe(7)
    expect(ledger.balance).toBe(13) // started at 20, net cost 7
  })

  it('reports a shortfall and deducts nothing when the agency cannot afford the increase', async () => {
    resetLedger(2)
    const result = await reconcileTaskCost(AGENCY, null, TASK, 5)
    expect(result).toEqual({ ok: false, shortfall: 5 })
    expect(ledger.balance).toBe(2)
    expect(ledger.charges).toHaveLength(0)
  })

  it('keeps each task separate', async () => {
    await reconcileTaskCost(AGENCY, null, 'task-A', 3)
    await reconcileTaskCost(AGENCY, null, 'task-B', 4)
    expect(await getAlreadyChargedForTask('task-A')).toBe(3)
    expect(await getAlreadyChargedForTask('task-B')).toBe(4)
    expect(ledger.balance).toBe(13)
  })
})

describe('grantAgencyCredits', () => {
  it('does nothing for zero or negative amounts', async () => {
    await grantAgencyCredits(AGENCY, 0, 'manual')
    await grantAgencyCredits(AGENCY, -5, 'manual')
    expect(ledger.rpcCalls).toHaveLength(0)
  })

  it('passes the Stripe event id through so a retried webhook cannot double-grant', async () => {
    await grantAgencyCredits(AGENCY, 10, 'subscription_renewal', { stripeEventId: 'evt_123' })
    expect(ledger.rpcCalls[0].args.p_stripe_event_id).toBe('evt_123')
  })

  it('only sends an expiry when one is given, so the database default applies otherwise', async () => {
    await grantAgencyCredits(AGENCY, 10, 'topup')
    await grantAgencyCredits(AGENCY, 10, 'manual', { expiresInDays: 365 })
    expect('p_expires_in_days' in ledger.rpcCalls[0].args).toBe(false)
    expect(ledger.rpcCalls[1].args.p_expires_in_days).toBe(365)
  })

  it('throws when the database call fails, so the webhook returns an error and Stripe retries', async () => {
    ledger.rpcError = 'db down'
    await expect(grantAgencyCredits(AGENCY, 10, 'topup')).rejects.toThrow('grant_agency_credits failed: db down')
  })
})

describe('spendAgencyCredits', () => {
  it('succeeds without a database call for a zero amount', async () => {
    expect(await spendAgencyCredits(AGENCY, 0, 'manual')).toBe(true)
    expect(ledger.rpcCalls).toHaveLength(0)
  })

  it('refuses to overdraw and deducts nothing', async () => {
    resetLedger(3)
    expect(await spendAgencyCredits(AGENCY, 5, 'service_request')).toBe(false)
    expect(ledger.balance).toBe(3)
  })

  it('returns false rather than throwing when the database call fails', async () => {
    ledger.rpcError = 'db down'
    expect(await spendAgencyCredits(AGENCY, 5, 'service_request')).toBe(false)
  })

  it('deducts and returns true when the balance covers it', async () => {
    expect(await spendAgencyCredits(AGENCY, 5, 'service_request')).toBe(true)
    expect(ledger.balance).toBe(15)
  })
})

describe('isNeverExpiring', () => {
  it('treats a date about 100 years out as never expiring', () => {
    const farOut = new Date(Date.now() + 36500 * 24 * 60 * 60 * 1000).toISOString()
    expect(isNeverExpiring(farOut)).toBe(true)
  })

  it('treats a normal 60-day expiry as expiring', () => {
    const soon = new Date(Date.now() + 60 * 24 * 60 * 60 * 1000).toISOString()
    expect(isNeverExpiring(soon)).toBe(false)
  })
})
