import { redirect } from 'next/navigation'
import { getTeamContext } from '@/lib/team-auth'
import { listForms } from '@/lib/forms-data'
import { formServices } from '@/lib/forms-builtin'
import { questionCount } from '@/lib/forms'
import { todayInBusinessTime } from '@/lib/team-projects'
import { FormList, type FormRow } from '@/components/wb/form-list'

export default async function TeamFormsPage() {
  const ctx = await getTeamContext()
  if (!ctx) redirect('/team/login')
  if (ctx.role !== 'admin') redirect('/team')

  const services = new Map(formServices().map((s) => [s.key, s]))
  const today = todayInBusinessTime()
  const day = (iso: string) => new Date(iso).toLocaleDateString('en-CA', { timeZone: 'America/New_York' })
  const edited = (iso: string | null) =>
    !iso ? '—' : day(iso) === today ? 'Today' : new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'America/New_York' })

  const rows: FormRow[] = (await listForms()).map((f) => {
    const used = f.services.map((k) => services.get(k)).filter((s) => s !== undefined)
    return {
      id: f.id,
      name: f.name,
      used: used.map((s) => s.label).join(', '),
      group: !used.length ? 'Not used yet' : used.some((s) => s.monthly) ? 'Monthly services' : 'One-time services',
      questions: questionCount(f.blocks),
      edited: edited(f.updatedAt),
      draft: f.state === 'draft',
    }
  })

  return (
    <div className="wb wb-work wb-fm">
      <FormList rows={rows} />
    </div>
  )
}
