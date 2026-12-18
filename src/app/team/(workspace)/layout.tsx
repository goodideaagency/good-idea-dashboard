import { redirect } from 'next/navigation'
import { getTeamContext, ROLE_LABEL } from '@/lib/team-auth'
import { TeamSidebar } from '@/components/team-sidebar'
import { teamSignout } from '../login/actions'

// Everything under /team (except the login page) needs a signed-in, active team member.
export default async function TeamWorkspaceLayout({ children }: { children: React.ReactNode }) {
  const ctx = await getTeamContext()
  if (!ctx) redirect('/team/login')

  return (
    <div className="min-h-screen lg:flex">
      <TeamSidebar name={ctx.displayName} roleLabel={ROLE_LABEL[ctx.role]} canTemplates={ctx.can('manage_forms_and_recurrence')} signout={teamSignout} />
      <main className="min-w-0 flex-1 bg-white">
        <div className="mx-auto w-full max-w-[1400px] px-4 py-8 sm:px-6 lg:px-10">{children}</div>
      </main>
    </div>
  )
}
