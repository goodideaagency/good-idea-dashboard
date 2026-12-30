import { redirect } from 'next/navigation'
import { getTeamContext } from '@/lib/team-auth'
import { listStatuses } from '@/lib/team-data'
import { todayInBusinessTime } from '@/lib/team-projects'
import { listAuditRows } from '@/lib/team-audits'
import { wakeDueWork } from '@/lib/wake'
import { AuditBoard } from '@/components/wb/audit-board'

// Audits: every monthly audit, for account managers and admins (decision 0013).
export default async function TeamAuditsPage() {
  const ctx = await getTeamContext()
  if (!ctx) redirect('/team/login')
  if (ctx.role === 'ads_manager') redirect('/team')

  await wakeDueWork()
  const today = todayInBusinessTime()
  const [rows, statuses] = await Promise.all([listAuditRows(today), listStatuses('internal')])

  return (
    <div className="wb wb-work wb-au">
      <h1>Audits</h1>
      <AuditBoard rows={rows} today={today} statuses={statuses} />
    </div>
  )
}
