import Link from 'next/link'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { getPaidProjectByKey } from '@/lib/service-catalog'
import { getPaidProjectOffer } from '@/lib/paid-projects'
import { SubmitButton } from '@/components/submit-button'
import { startPaidProjectCheckout } from './actions'
import { PageFrame } from '@/components/page-frame'
import { FORM_INPUT, FORM_LABEL, FORM_SUBMIT } from '@/lib/form-styles'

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
    <PageFrame narrow title={offer.name} crumbs={[{ label: 'Services', href: '/dashboard/request' }]}>

      <p className="mt-2 text-sm text-gray-500">
        Costs <span className="font-semibold text-gray-900">${(offer.amount / 100).toLocaleString('en-US')}</span>
      </p>

      <div className="mt-6">
        {error && <p className="mb-4 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
        {profiles.length === 0 ? (
          <p className="text-sm text-gray-500">
            You don&apos;t have any account profiles yet.{' '}
            <Link href={newClientHref} className="underline underline-offset-2">
              Create one first.
            </Link>
          </p>
        ) : (
          <form action={startPaidProjectCheckout} className="space-y-5">
            <input type="hidden" name="project_key" value={project.key} />
            <div>
              <label className={FORM_LABEL} htmlFor="account_id">
                Which account is this for?<span className="ml-1 text-[#d9453b]" aria-hidden>*</span>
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
                className={FORM_INPUT}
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
                  Create a new account profile
                </Link>
                .
              </p>
            </div>
            <div className="flex justify-end pt-4">
              <SubmitButton
                pendingText="Redirecting to payment…"
                className={FORM_SUBMIT}
              >
                Continue to payment
              </SubmitButton>
            </div>
          </form>
        )}
      </div>
    </PageFrame>
  )
}
