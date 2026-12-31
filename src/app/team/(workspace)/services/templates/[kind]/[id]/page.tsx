import { notFound, redirect } from 'next/navigation'
import { getTeamContext } from '@/lib/team-auth'
import { getFormForEdit } from '@/lib/forms-data'
import { loadServices } from '@/lib/services-data'
import { serviceEntries } from '@/lib/services'
import { TemplateEditor } from '@/components/wb/template-editor'
import { FormTemplateEditor } from '@/components/wb/form-template-editor'

export default async function TeamTemplatePage({ params }: { params: Promise<{ kind: string; id: string }> }) {
  const ctx = await getTeamContext()
  if (!ctx) redirect('/team/login')
  if (ctx.role !== 'admin') redirect('/team')

  const { kind, id } = await params
  if (kind !== 'form' && kind !== 'check' && kind !== 'audit') notFound()
  const data = await loadServices()

  if (kind === 'form') {
    const form = await getFormForEdit(id)
    if (!form) notFound()
    const usedBy = data.forms.find((f) => f.id === form.id)?.usedBy ?? []
    const monthly = serviceEntries().some((s) => s.monthly && usedBy.includes(s.label))
    return (
      <div className="wb wb-work wb-fm">
        <FormTemplateEditor key={form.id} form={form} usedBy={usedBy} monthly={monthly} />
      </div>
    )
  }

  const listKind = kind === 'check' ? 'work' : 'audit'
  const template = data.lists.find((l) => l.id === id && l.kind === listKind) ?? null
  if (!template && id !== 'new') notFound()
  return (
    <div className="wb wb-work wb-fm">
      <TemplateEditor key={id} kind={listKind} template={template} />
    </div>
  )
}
