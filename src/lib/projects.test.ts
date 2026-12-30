import { describe, it, expect, vi, beforeEach } from 'vitest'

const tables: Record<string, unknown[]> = {}

// A query builder that ignores its filters and resolves to the table's rows.
function fakeClient() {
  return {
    from(table: string) {
      const query = {
        select: () => query,
        eq: () => query,
        neq: () => query,
        in: () => query,
        then: (resolve: (v: { data: unknown[] }) => void) => resolve({ data: tables[table] ?? [] }),
      }
      return query
    },
  }
}

vi.mock('@/lib/supabase/server', () => ({ createClient: async () => fakeClient() }))
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: () => fakeClient() }))
vi.mock('@/lib/form-drafts', () => ({ listFormDraftsForAgency: async () => [] }))
vi.mock('@/lib/clickup', () => ({ listTaskSummariesForAccount: async () => [] }))

import { listIncompleteForms, type ProjectTask } from '@/lib/projects'

const ORIGINAL = 'price_1RiIbAFMJ3Zn4Zd2G6YYzB0C' // White Label PPC
const COPY = 'price_1UsUCzFMJ3Zn4Zd2GB54j2fE' // the $1,000 copy, same project name

const existingProject = [{ accountId: 'acct', name: 'White Label PPC — Monthly Management' }] as ProjectTask[]
const sub = (price: string, createdAt = '2026-12-30T22:00:00Z') => ({
  account_id: 'acct',
  stripe_price_id: price,
  created_at: createdAt,
  accounts: { name: 'Ironclad Roofing Co.' },
})
const sentForm = (price: string, createdAt: string) => ({
  account_id: 'acct',
  context: { price_id: price },
  created_at: createdAt,
})

beforeEach(() => {
  for (const key of Object.keys(tables)) delete tables[key]
})

describe('unfinished forms for the $1,000 PPC copy', () => {
  it('still shows when the client already has a PPC project of the same name', async () => {
    tables.subscriptions = [sub(COPY)]
    const forms = await listIncompleteForms('agency', existingProject)
    expect(forms.map((f) => f.accountName)).toEqual(['Ironclad Roofing Co.'])
  })

  it('goes away once its own form has been sent in', async () => {
    tables.subscriptions = [sub(COPY)]
    tables.intake_submissions = [sentForm(COPY, '2026-12-30T22:05:00Z')]
    expect(await listIncompleteForms('agency', existingProject)).toEqual([])
  })

  it('ignores a form sent for an earlier purchase', async () => {
    tables.subscriptions = [sub(COPY)]
    tables.intake_submissions = [sentForm(COPY, '2026-11-01T00:00:00Z')]
    expect(await listIncompleteForms('agency', existingProject)).toHaveLength(1)
  })

  it('leaves the original service judged by its project, as before', async () => {
    tables.subscriptions = [sub(ORIGINAL)]
    expect(await listIncompleteForms('agency', existingProject)).toEqual([])
    expect(await listIncompleteForms('agency', [])).toHaveLength(1)
  })
})
