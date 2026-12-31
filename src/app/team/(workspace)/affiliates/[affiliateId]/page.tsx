import { headers } from 'next/headers'
import { notFound, redirect } from 'next/navigation'
import { getTeamContext } from '@/lib/team-auth'
import { buildStatement, getAffiliateById, hasLiveManagedAccount, listStoredStatements, loadCommissionData, moneyExact, monthKey, periodLabel, previousMonthKey, termsSummary, hasIntroDiscount, introDiscountText } from '@/lib/affiliates'
import { AffiliateDetail } from '@/components/wb/affiliate-boards'

const day = (iso: string) => new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'America/New_York' })

export default async function AffiliatePage({
  params,
  searchParams,
}: {
  params: Promise<{ affiliateId: string }>
  searchParams: Promise<{ period?: string }>
}) {
  const ctx = await getTeamContext()
  if (!ctx) redirect('/team/login')
  if (ctx.role !== 'admin') redirect('/team')

  const { affiliateId } = await params
  const affiliate = await getAffiliateById(affiliateId)
  if (!affiliate) notFound()

  const asked = (await searchParams).period ?? ''
  const current = monthKey(new Date())
  const period = /^\d{4}-(0[1-9]|1[0-2])$/.test(asked) ? asked : previousMonthKey()
  const [data, stored] = await Promise.all([loadCommissionData(affiliate), listStoredStatements(affiliateId)])
  const st = buildStatement(data, period, stored)

  const host = (await headers()).get('host') ?? ''
  const base = process.env.NEXT_PUBLIC_SITE_URL ?? `${host.includes('localhost') ? 'http' : 'https'}://${host}`
  const discount = hasIntroDiscount(affiliate)
    ? `${introDiscountText(affiliate)} each managed account for ${affiliate.intro_discount_months} month${affiliate.intro_discount_months === 1 ? '' : 's'}`
    : 'None'

  return (
    <AffiliateDetail
      affiliate={{
        id: affiliate.id,
        name: affiliate.name,
        code: affiliate.code,
        contactEmail: affiliate.contact_email,
        notes: affiliate.notes,
        active: affiliate.active,
        terms: termsSummary(affiliate),
        discount,
        link: `${base}/signup?ref=${affiliate.code}`,
      }}
      statement={{
        period,
        label: periodLabel(period),
        currentMonth: current,
        paid: st.paid ? `Paid ${day(st.paid.paidAt)}${st.paid.reference ? ` · ${st.paid.reference}` : ''}` : null,
        ended: period < current,
        incomplete: !st.paid && data.incomplete,
        lines: st.lines.map((l) => ({
          agency: l.agencyName,
          label: l.label,
          note: l.note ?? null,
          started: l.startDate ? day(l.startDate) : '—',
          fees: moneyExact(l.feesCents),
          commission: moneyExact(l.commissionCents),
        })),
        fees: moneyExact(st.feesCents),
        commission: moneyExact(st.commissionCents),
        adjustments: st.adjustments.map((a) => ({ label: `Adjustment for ${periodLabel(a.period)}`, amount: moneyExact(a.cents) })),
        total: moneyExact(st.totalCents),
      }}
      agencies={data.agencies.map((a) => ({
        id: a.id,
        name: a.name,
        referred: day(a.referredAt.toISOString()),
        how: a.source === 'code' ? 'Used code' : a.source === 'manual' ? 'Tagged by hand' : '—',
        active: hasLiveManagedAccount(a),
      }))}
      history={stored.map((s) => ({
        period: s.period,
        label: periodLabel(s.period),
        paid: day(s.paid_at),
        reference: s.payment_reference,
        total: moneyExact(s.total_cents),
      }))}
    />
  )
}
