import { notFound, redirect } from 'next/navigation'
import { getTeamContext } from '@/lib/team-auth'
import { getFormForEdit } from '@/lib/forms-data'
import { formServices } from '@/lib/forms-builtin'
import { FormBuilder } from '@/components/wb/form-builder'

export default async function TeamFormPage({ params }: { params: Promise<{ formId: string }> }) {
  const ctx = await getTeamContext()
  if (!ctx) redirect('/team/login')
  if (ctx.role !== 'admin') redirect('/team')

  const { formId } = await params
  const form = await getFormForEdit(formId)
  if (!form) notFound()

  return (
    <div className="wb wb-work wb-fm">
      <FormBuilder key={form.id} initial={form} services={formServices()} />
    </div>
  )
}
