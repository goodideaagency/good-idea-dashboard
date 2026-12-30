import Link from 'next/link'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { ONE_TIME_SERVICES } from '@/lib/service-catalog'
import { listPlansForAgency } from '@/lib/plans'
import { listPaidProjectOffers } from '@/lib/paid-projects'

function money(cents: number) {
  return `$${(cents / 100).toLocaleString('en-US')}`
}

export default async function RequestServicePage() {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) redirect('/login')

  const { data: membership } = await supabase
    .from('agency_users')
    .select('agencies(name)')
    .eq('user_id', user.id)
    .maybeSingle()
  const agencyName = (membership?.agencies as { name?: string } | null)?.name ?? ''
  const [allPlans, paidOffers] = await Promise.all([
    listPlansForAgency(agencyName),
    listPaidProjectOffers(agencyName),
  ])
  // Agency Credits plans live on /dashboard/credits now, alongside the
  // one-time top-ups, not here.
  const plans = allPlans.filter((p) => p.creditsPerCycle === 0)

  return (
    <div>
      <h1 className="text-[28px] font-semibold tracking-tight text-gray-900">Start a new project</h1>
      <p className="mt-1 text-sm text-gray-500">Select a service below to start your new project.</p>

      <p className="mt-10 text-xs font-mono uppercase tracking-wide text-gray-400">Services</p>
      <div className="mt-4 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
        {ONE_TIME_SERVICES.map((s) => (
          <div
            key={s.key}
            className="flex flex-col justify-between bg-white p-6 rounded-md border border-[#e7e2d3]"
          >
            <div>
              <p className="text-lg font-semibold text-gray-900">{s.label}</p>
              <p className="mt-1 text-sm text-gray-500">{s.baseCreditCost} credits</p>
            </div>
            <Link
              href={`/dashboard/request/${s.key}`}
              className="mt-8 flex items-center justify-center gap-2 rounded bg-[#1a1a1a] px-4 py-2.5 text-sm font-semibold text-white hover:brightness-110"
            >
              Start This Service
            </Link>
          </div>
        ))}
        {paidOffers.map(({ project, name, amount }) => (
          <div
            key={project.key}
            className="flex flex-col justify-between bg-white p-6 rounded-md border border-[#e7e2d3]"
          >
            <div>
              <p className="text-lg font-semibold text-gray-900">{name}</p>
              <p className="mt-1 text-sm text-gray-500">{money(amount)}</p>
            </div>
            <Link
              href={`/dashboard/paid-project/${project.key}`}
              className="mt-8 flex items-center justify-center gap-2 rounded bg-[#1a1a1a] px-4 py-2.5 text-sm font-semibold text-white hover:brightness-110"
            >
              Start This Service
            </Link>
          </div>
        ))}
      </div>

      <p className="mt-10 text-xs font-mono uppercase tracking-wide text-gray-400">Managed Account</p>
      {plans.length === 0 ? (
        <p className="mt-4 text-sm text-gray-500">
          No managed plans available for your agency yet. Contact Good Idea to get set up.
        </p>
      ) : (
        <div className="mt-4 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {plans.map((p) => (
            <div
              key={p.id}
              className="flex flex-col justify-between bg-white p-6 rounded-md border border-[#e7e2d3]"
            >
              <div>
                <p className="text-lg font-semibold text-gray-900">{p.name}</p>
                <p className="mt-2 flex items-baseline gap-1">
                  <span className="text-3xl font-semibold text-gray-900">{money(p.amount)}</span>
                  <span className="text-sm text-gray-500">/{p.interval}</span>
                </p>
              </div>
              <Link
                href={`/dashboard/add?plan=${encodeURIComponent(p.id)}`}
                className="mt-8 flex items-center justify-center gap-2 rounded bg-[#1a1a1a] px-4 py-2.5 text-sm font-semibold text-white hover:brightness-110"
              >
                Start This Service
              </Link>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
