import { redirect } from 'next/navigation'
import { getTeamContext } from '@/lib/team-auth'
import { createAdminClient } from '@/lib/supabase/admin'
import { termsSummary, type Affiliate } from '@/lib/affiliates'
import { AffiliateList } from '@/components/wb/affiliate-boards'

export default async function AffiliatesPage() {
  const ctx = await getTeamContext()
  if (!ctx) redirect('/team/login')
  if (ctx.role !== 'admin') redirect('/team')

  const db = createAdminClient()
  const [{ data: affiliates }, { data: referred }] = await Promise.all([
    db.from('affiliates').select('*').order('created_at'),
    db.from('agencies').select('affiliate_id').not('affiliate_id', 'is', null),
  ])
  const rows = ((affiliates ?? []) as Affiliate[]).map((a) => ({
    id: a.id,
    name: a.name,
    code: a.code,
    active: a.active,
    terms: termsSummary(a),
    referred: (referred ?? []).filter((r) => r.affiliate_id === a.id).length,
  }))
  return <AffiliateList rows={rows} />
}
