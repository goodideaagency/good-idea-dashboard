import { redirect } from 'next/navigation'
import { getTeamContext } from '@/lib/team-auth'
import { listTeamNotifications } from '@/lib/team-notifications'
import { typesFor } from '@/lib/team-notification-feed'
import { todayInBusinessTime } from '@/lib/team-projects'
import { wakeDueWork } from '@/lib/wake'
import { NotificationBoard } from '@/components/wb/notification-board'

export default async function TeamNotificationsPage() {
  const ctx = await getTeamContext()
  if (!ctx) redirect('/team/login')

  await wakeDueWork()
  const rows = await listTeamNotifications(ctx.userId, todayInBusinessTime())

  return (
    <div className="wb wb-work wb-nt">
      <NotificationBoard rows={rows} now={new Date().toISOString()} types={typesFor(ctx.role)} />
    </div>
  )
}
