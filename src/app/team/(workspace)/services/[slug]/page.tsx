import { notFound, redirect } from 'next/navigation'
import { getTeamContext } from '@/lib/team-auth'
import { loadServices } from '@/lib/services-data'
import { ServiceEditor } from '@/components/wb/service-editor'

export default async function TeamServicePage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ tab?: string }> }) {
  const ctx = await getTeamContext()
  if (!ctx) redirect('/team/login')
  if (ctx.role !== 'admin') redirect('/team')

  const [{ slug }, { tab }] = await Promise.all([params, searchParams])
  const data = await loadServices()
  const service = data.services.find((s) => s.slug === slug)
  if (!service) notFound()

  return (
    <div className="wb wb-work wb-fm">
      <ServiceEditor key={service.slug} service={service} forms={data.forms} lists={data.lists} initialTab={tab === 'check' || tab === 'audit' ? tab : 'form'} />
    </div>
  )
}
