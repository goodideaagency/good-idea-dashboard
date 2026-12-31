import type { NextRequest } from 'next/server'
import { getTeamContext } from '@/lib/team-auth'
import {
  buildStatement, getAffiliateById, listStoredStatements, loadCommissionData, previousMonthKey, statementToCsv,
} from '@/lib/affiliates'

// The report sent with each payout: every referred account, its start date, fees collected, commission.
export async function GET(req: NextRequest, { params }: { params: Promise<{ affiliateId: string }> }) {
  const { affiliateId } = await params
  if ((await getTeamContext())?.role !== 'admin') return new Response('Not found', { status: 404 })
  const affiliate = await getAffiliateById(affiliateId)
  if (!affiliate) return new Response('Not found', { status: 404 })

  const asked = req.nextUrl.searchParams.get('period') ?? ''
  const period = /^\d{4}-(0[1-9]|1[0-2])$/.test(asked) ? asked : previousMonthKey()
  const [data, stored] = await Promise.all([loadCommissionData(affiliate), listStoredStatements(affiliateId)])
  const st = buildStatement(data, period, stored)
  if (!st.paid && data.incomplete) return new Response('Stripe could not be read completely. Try again.', { status: 503 })

  return new Response(statementToCsv(affiliate, st), {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="${affiliate.code}-statement-${period}.csv"`,
      'Cache-Control': 'no-store',
    },
  })
}
