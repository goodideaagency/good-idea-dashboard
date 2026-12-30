import { redirect } from 'next/navigation'
import { getTeamContext } from '@/lib/team-auth'
import { loadTeam } from '@/lib/team-members-data'
import { todayInBusinessTime } from '@/lib/team-projects'
import { TeamBoard } from '@/components/wb/team-board'

export default async function TeamMembersPage() {
  const ctx = await getTeamContext()
  if (!ctx) redirect('/team/login')
  if (ctx.role !== 'admin') redirect('/team')

  const { members, tree } = await loadTeam(ctx.userId)

  return (
    <div className="wb wb-work wb-tm">
      <TeamBoard members={members} tree={tree} today={todayInBusinessTime()} />
    </div>
  )
}
