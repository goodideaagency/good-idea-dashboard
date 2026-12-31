import { redirect } from 'next/navigation'

export default async function TeamFormPage({ params }: { params: Promise<{ formId: string }> }) {
  const { formId } = await params
  redirect(`/team/services/templates/form/${encodeURIComponent(formId)}`)
}
