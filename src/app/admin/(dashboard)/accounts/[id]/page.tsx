import Link from 'next/link'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { isAdmin } from '@/lib/admin-auth'
import { listInvoicesForSubscription } from '@/lib/transactions'
import { AccountServices, type AccountService } from '@/components/account-services'
import { updateSubscriptionStateAdmin, deleteAccount } from './actions'
import { DeleteAccountButton } from '@/components/delete-account-button'

type AccountRow = {
  id: string
  name: string
  website: string | null
  agencies: { name?: string } | null
  subscriptions: {
    stripe_subscription_id: string | null
    product_name: string | null
    status: string | null
    cancel_at_period_end: boolean | null
    current_period_end: string | null
    created_at: string | null
  }[]
}

export default async function AdminAccountDetailPage({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  const { id } = await params
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) redirect('/admin/login')
  if (!(await isAdmin(user.email))) redirect('/dashboard')

  const admin = createAdminClient()
  const { data: account } = await admin
    .from('accounts')
    .select(
      'id, name, website, agencies(name), subscriptions(stripe_subscription_id, product_name, status, cancel_at_period_end, current_period_end, created_at)'
    )
    .eq('id', id)
    .maybeSingle<AccountRow>()

  if (!account) redirect('/admin')

  const subs = [...(account.subscriptions ?? [])].sort((a, b) =>
    (a.created_at ?? '').localeCompare(b.created_at ?? '')
  )

  const activeSubs = subs.filter((s) => s.status === 'active' || s.status === 'trialing')
  const activeSubscriptionSummary =
    activeSubs.length > 0
      ? `${activeSubs.length} active subscription${activeSubs.length === 1 ? '' : 's'} (${activeSubs
          .map((s) => s.product_name ?? 'unnamed plan')
          .join(', ')})`
      : undefined

  // This client's projects, from the workspace's own tables.
  const { data: projectRows } = await admin
    .from('projects')
    .select('id, title, client_status_id')
    .eq('account_id', account.id)
    .order('created_at', { ascending: false })
  const { data: statusRows } = await admin.from('status_definitions').select('id, label').eq('kind', 'client')
  const statusLabel = new Map((statusRows ?? []).map((r) => [r.id as string, r.label as string]))
  const projects = (projectRows ?? []).map((p) => ({
    id: p.id as string,
    title: p.title as string,
    status: statusLabel.get(p.client_status_id as string) ?? '',
  }))

  // Fetch each service's transaction history (one Stripe call per subscription).
  const services: AccountService[] = await Promise.all(
    subs.map(async (s) => ({
      ...s,
      txns: s.stripe_subscription_id
        ? await listInvoicesForSubscription(s.stripe_subscription_id)
        : [],
    }))
  )

  return (
    <div>
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-semibold text-gray-900">{account.name}</h1>
          <p className="mt-1 text-sm text-gray-500">
            {account.agencies?.name ?? 'Unknown agency'}
            {account.website ? ` · ${account.website}` : ''}
          </p>
        </div>
        <Link
          href="/admin"
          className="text-sm text-gray-700 hover:text-gray-900 font-mono uppercase tracking-wide"
        >
          Back to agencies
        </Link>
      </div>

      <div className="mx-auto mt-8 max-w-3xl">
        <p className="text-xs font-mono uppercase tracking-wide text-gray-400">
          Projects{projects.length > 0 ? ` (${projects.length})` : ''}
        </p>
        {projects.length === 0 ? (
          <p className="mt-4 text-sm text-gray-500">No projects yet for this client.</p>
        ) : (
          <div className="mt-4 space-y-3">
            {projects.map((p) => (
              <Link
                key={p.id}
                href={`/team/projects/${p.id}`}
                className="flex items-center justify-between bg-white p-4 ring-1 ring-[#ece7d8] hover:bg-gray-50"
              >
                <span className="text-sm font-medium text-gray-900">{p.title}</span>
                <span className="text-xs font-mono uppercase tracking-wide text-gray-500">{p.status}</span>
              </Link>
            ))}
          </div>
        )}

        <p className="mt-10 text-xs font-mono uppercase tracking-wide text-gray-400">
          Services{services.length > 0 ? ` (${services.length})` : ''}
        </p>
        <div className="mt-4">
          <AccountServices
            accountId={account.id}
            services={services}
            action={updateSubscriptionStateAdmin}
            showSubscriptionId
          />
        </div>

        <div className="mt-10 border-t border-[#ece7d8] pt-6">
          <DeleteAccountButton
            accountId={account.id}
            accountName={account.name}
            activeSubscriptionSummary={activeSubscriptionSummary}
            action={deleteAccount}
          />
        </div>
      </div>
    </div>
  )
}
