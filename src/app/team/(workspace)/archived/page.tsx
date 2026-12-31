import { redirect } from 'next/navigation'
import { getTeamContext } from '@/lib/team-auth'
import { createAdminClient } from '@/lib/supabase/admin'
import { ArchivedBoard } from '@/components/wb/archived-board'

export default async function TeamArchivedPage() {
  const ctx = await getTeamContext()
  if (!ctx) redirect('/team/login')
  if (ctx.role !== 'admin') redirect('/team')

  const admin = createAdminClient()
  const [agencies, accounts] = await Promise.all([
    admin.from('agencies').select('id, name, archived').order('name'),
    admin.from('accounts').select('id, name, agency_id, archived').order('name'),
  ])
  const failed = agencies.error ?? accounts.error
  if (failed) throw new Error(`Could not load the archive: ${failed.message}`)

  const names = new Map(agencies.data!.map((a) => [a.id as string, a.name as string]))
  return (
    <div className="wb wb-work wb-ar">
      <ArchivedBoard
        agencies={agencies.data!
          .filter((a) => a.archived)
          .map((a) => ({ id: a.id as string, name: a.name as string, detail: String(accounts.data!.filter((c) => c.agency_id === a.id).length), href: `/team/agencies/${a.id}` }))}
        accounts={accounts.data!
          .filter((c) => c.archived)
          .map((c) => ({ id: c.id as string, name: c.name as string, detail: names.get(c.agency_id as string) ?? '', href: `/team/agencies/${c.agency_id}` }))}
      />
    </div>
  )
}
