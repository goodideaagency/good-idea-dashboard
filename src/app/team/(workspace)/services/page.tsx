import { redirect } from 'next/navigation'
import { getTeamContext } from '@/lib/team-auth'
import { questionCount } from '@/lib/forms'
import { loadServices, type ServicesData } from '@/lib/services-data'
import { ServiceList, type ServiceListRow, type TemplateListRow } from '@/components/wb/service-list'

const plural = (n: number, word: string) => (n ? `${n} ${word}${n === 1 ? '' : 's'}` : null)
const tagFor = (state: string | undefined): ServiceListRow['tag'] => (state === 'draft' ? 'Draft' : state === 'changed' ? 'Unpublished' : null)

function rows({ services, forms, lists }: ServicesData) {
  const size = (id: string | undefined) => lists.find((l) => l.id === id)?.items.length ?? 0
  const serviceRows: ServiceListRow[] = services.map((s) => {
    const form = forms.find((f) => f.id === s.formId)
    const items = plural(size(s.work?.templateId), 'item')
    const repeat = s.work?.cadence === 'weekly' ? 'Weekly' : s.work?.cadence === 'monthly' ? 'Monthly' : s.work?.cadence === 'every_n_days' ? `Every ${s.work.days} days` : null
    return {
      slug: s.slug,
      label: s.label,
      monthly: s.monthly,
      tag: tagFor(form?.state),
      form: form ? plural(questionCount(form.blocks), 'question') : null,
      work: items && repeat && s.monthly ? `${repeat} · ${items}` : items,
      audit: plural(size(s.audit?.templateId), 'item'),
    }
  })
  const templateRows: TemplateListRow[] = [
    ...forms.map((f) => ({
      kind: 'form' as const,
      id: f.id,
      name: f.name,
      usedBy: f.usedBy.join(', '),
      size: plural(questionCount(f.blocks), 'question'),
      tag: tagFor(f.state),
      deletable: !f.usedBy.length && !f.id.startsWith('builtin-'),
    })),
    ...lists.map((l) => ({
      kind: l.kind,
      id: l.id,
      name: l.name,
      usedBy: l.usedBy.join(', '),
      size: plural(l.items.length, 'item'),
      tag: null,
      deletable: !l.usedBy.length,
    })),
  ]
  return { serviceRows, templateRows }
}

export default async function TeamServicesPage({ searchParams }: { searchParams: Promise<{ view?: string }> }) {
  const ctx = await getTeamContext()
  if (!ctx) redirect('/team/login')
  if (ctx.role !== 'admin') redirect('/team')

  const { view } = await searchParams
  const { serviceRows, templateRows } = rows(await loadServices())
  return (
    <div className="wb wb-work wb-fm">
      <ServiceList initialView={view === 'templates' ? 'templates' : 'services'} services={serviceRows} templates={templateRows} />
    </div>
  )
}
