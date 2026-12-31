// The numbers on the team's Agencies overview, worked out the same way the old admin did: archived
// agencies and agencies owned by one of our own admin logins are left out of both list and totals.

import { calculateMrrCents } from '@/lib/mrr'

const LIVE = new Set(['active', 'trialing'])

type Agency = { id: string; name: string; archived: boolean | null }
type Sub = {
  agency_id: string | null
  status: string | null
  amount_cents: number | null
  interval: string | null
  cancel_at_period_end: boolean | null
}

export function summarizeAgencies(agencies: Agency[], subs: Sub[], ownedByAdmin: Set<string>) {
  const rows = agencies
    .filter((a) => !a.archived && !ownedByAdmin.has(a.id))
    .map((a) => {
      const mine = subs.filter((s) => s.agency_id === a.id)
      return {
        id: a.id,
        name: a.name,
        activeSubscriptions: mine.filter((s) => s.status && LIVE.has(s.status)).length,
        pendingCancellation: mine.filter((s) => s.status && LIVE.has(s.status) && s.cancel_at_period_end).length,
        mrrCents: calculateMrrCents(mine),
      }
    })
  const sum = (key: 'activeSubscriptions' | 'pendingCancellation' | 'mrrCents') => rows.reduce((n, r) => n + r[key], 0)
  return {
    rows,
    totals: {
      activeSubscriptions: sum('activeSubscriptions'),
      agencies: rows.length,
      pendingCancellation: sum('pendingCancellation'),
      mrrCents: sum('mrrCents'),
    },
  }
}
