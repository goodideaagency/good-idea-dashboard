import { redirect } from 'next/navigation'
import { getTeamContext } from '@/lib/team-auth'
import { listPendingIntake } from '@/lib/team-admin'
import { IntakeList } from '@/components/wb/intake-list'

// Forms a client submitted that never became a project, for a person to follow up.
export default async function IntakeRecoveryPage() {
  const ctx = await getTeamContext()
  if (!ctx) redirect('/team/login')
  if (ctx.role !== 'admin') redirect('/team')
  return <IntakeList rows={await listPendingIntake()} />
}
