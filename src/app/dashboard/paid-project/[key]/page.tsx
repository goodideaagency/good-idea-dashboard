import Link from 'next/link'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { getPaidProjectByKey } from '@/lib/service-catalog'
import { getPaidProjectOffer } from '@/lib/paid-projects'
import { SubmitButton } from '@/components/submit-button'
import { startPaidProjectCheckout } from './actions'

const inputCls =
  'mt-1 w-full rounded border border-[#e7e2d3] px-3 py-2 text-sm text-gray-900 outline-none focus:border-gray-900'

export default async function PaidProjectPage({
  params,
  searchParams,
}: {
  params: Promise<{ key: string }>
  searchParams: Promise<{ error?: string; account_id?: string }>
}) {
  const { key } = await params
  const { error, account_id: preselectedAccountId } = await searchParams
  const project = getPaidProjectByKey(key)
  if (!project) redirect('/dashboard/request')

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

  const [offer, { data: accounts }] = await Promise.all([
    getPaidProjectOffer(project, agencyName),
    supabase.from('accounts').select('id, name').eq('archived', false).order('name'),
  ])
  if (!offer) redirect('/dashboard/request')
  const profiles = accounts ?? []
  const newClientHref = `/dashboard/clients/new?next=${encodeURIComponent(`/dashboard/paid-project/${key}`)}`

  return (
    <div>
      <div className="flex items-center justify-between">
        <h1 className="text-[28px] font-semibold tracking-tight text-gray-900">{offer.name}</h1>
        <Link
          href="/dashboard/request"
          className="text-sm text-gray-700 hover:text-gray-900 font-mono uppercase tracking-wide"
        >
          Back
        </Link>
      </div>

      <p className="mt-2 text-sm text-gray-500">
        Costs <span className="font-semibold text-gray-900">${(offer.amount / 100).toLocaleString('en-US')}</span>
      </p>

      <div className="mt-6 max-w-xl bg-white p-6 rounded-md border border-[#e7e2d3]">
        {error && <p className="mb-4 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
        {profiles.length === 0 ? (
          <p className="text-sm text-gray-500">
            You don&apos;t have any client profiles yet.{' '}
            <Link href={newClientHref} className="underline underline-offset-2">
              Create one first.
            </Link>
          </p>
        ) : (
          <form action={startPaidProjectCheckout} className="space-y-4">
            <input type="hidden" name="project_key" value={project.key} />
            <div>
              <label className="block text-sm font-medium text-gray-700" htmlFor="account_id">
                Which client is this for?
              </label>
              <select
                id="account_id"
                name="account_id"
                required
                defaultValue={
                  preselectedAccountId && profiles.some((a) => a.id === preselectedAccountId)
                    ? preselectedAccountId
                    : profiles[0].id
                }
                className={inputCls}
              >
                {profiles.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
              <p className="mt-1 text-xs text-gray-400">
                Don&apos;t see them?{' '}
                <Link href={newClientHref} className="underline underline-offset-2">
                  Create a new client profile
                </Link>
                .
              </p>
            </div>
            <SubmitButton
              pendingText="Redirecting to payment…"
              className="rounded bg-[#f7cf4a] px-4 py-2 text-sm font-semibold text-black hover:brightness-95 disabled:cursor-not-allowed disabled:opacity-60"
            >
              Continue to payment
            </SubmitButton>
          </form>
        )}
      </div>
    </div>
  )
}
