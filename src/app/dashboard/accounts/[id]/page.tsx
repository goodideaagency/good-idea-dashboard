import Link from 'next/link'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { listInvoicesForSubscription } from '@/lib/transactions'
import { listPlansForAgency } from '@/lib/plans'
import { AccountServices, type AccountService } from '@/components/account-services'
import { AddServiceForm } from '@/components/add-service-form'
import { addServiceAndCheckout } from '../../actions'
import { updateSubscriptionState } from './actions'

type AccountRow = {
  id: string
  name: string
  website: string | null
  subscriptions: {
    stripe_subscription_id: string | null
    product_name: string | null
    status: string | null
    cancel_at_period_end: boolean | null
    current_period_end: string | null
    created_at: string | null
  }[]
}

export default async function AccountDetailPage({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  const { id } = await params
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) redirect('/login')

  // Row-level security ensures this only returns an account in the user's agency.
  const { data: account } = await supabase
    .from('accounts')
    .select(
      'id, name, website, subscriptions(stripe_subscription_id, product_name, status, cancel_at_period_end, current_period_end, created_at)'
    )
    .eq('id', id)
    .maybeSingle<AccountRow>()

  if (!account) redirect('/dashboard/accounts')

  // The agency's name drives which plans are offered for the new service.
  const { data: membership } = await supabase
    .from('agency_users')
    .select('agencies(name)')
    .eq('user_id', user.id)
    .maybeSingle()
  const agencyName = (membership?.agencies as { name?: string } | null)?.name ?? ''
  const plans = await listPlansForAgency(agencyName)

  const subs = [...(account.subscriptions ?? [])].sort((a, b) =>
    (a.created_at ?? '').localeCompare(b.created_at ?? '')
  )

  // Fetch each service's transaction history (one Stripe call per subscription).
  const services: AccountService[] = await Promise.all(
    subs.map(async (s) => ({
      ...s,
      txns: s.stripe_subscription_id
        ? await listInvoicesForSubscription(s.stripe_subscription_id)
        : [],
    }))
  )

  // The invoice Stripe is actively retrying for a past_due/unpaid
  // subscription -- its hosted page is the direct "update card and pay this"
  // link, no Customer Portal setup required. Surfaced as its own banner
  // here rather than buried in each service's own transaction table, since
  // this is exactly the account someone lands on to reconcile a failed
  // payment (see the Managed Accounts list page for the same failure state).
  const failedInvoiceUrl = services
    .filter((s) => s.status === 'past_due' || s.status === 'unpaid')
    .flatMap((s) => s.txns)
    .find((t) => t.status === 'open')?.url

  return (
    <div>
      {failedInvoiceUrl && (
        <div className="mb-6 border-l-4 border-[#E0521B] bg-[#FDEDE3] p-4 ring-1 ring-[#F3C7AC]">
          <p className="text-sm font-medium text-[#9A3412]">
            A payment on this account failed. Update your payment method to keep this service
            active.
          </p>
          <a
            href={failedInvoiceUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-3 inline-block bg-[#E0521B] px-4 py-2 text-sm font-semibold text-white hover:brightness-110"
          >
            Complete payment →
          </a>
        </div>
      )}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-[28px] font-semibold tracking-tight text-gray-900">{account.name}</h1>
          {account.website && <p className="mt-1 text-sm text-gray-500">{account.website}</p>}
        </div>
        <div className="flex items-center gap-2">
          <Link
            href={`/dashboard/clients/${account.id}`}
            className="text-sm text-gray-700 hover:text-gray-900 font-mono uppercase tracking-wide"
          >
            Profile
          </Link>
          <Link
            href="/dashboard/accounts"
            className="text-sm text-gray-700 hover:text-gray-900 font-mono uppercase tracking-wide"
          >
            Back to accounts
          </Link>
        </div>
      </div>

      <div className="mx-auto mt-8 max-w-3xl">
        <p className="text-xs font-mono uppercase tracking-wide text-gray-400">
          Services{services.length > 0 ? ` (${services.length})` : ''}
        </p>
        <div className="mt-4">
          <AccountServices
            accountId={account.id}
            services={services}
            action={updateSubscriptionState}
          />
        </div>

        <p className="mt-10 text-xs font-mono uppercase tracking-wide text-gray-400">
          Add another service
        </p>
        <div className="mt-4 bg-white p-5 rounded-md border border-[#e7e2d3]">
          <AddServiceForm
            action={addServiceAndCheckout}
            plans={plans}
            accounts={[]}
            fixedAccountId={account.id}
          />
        </div>
      </div>
    </div>
  )
}
