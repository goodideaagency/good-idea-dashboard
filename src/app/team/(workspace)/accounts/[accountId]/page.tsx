import { notFound, redirect } from 'next/navigation'
import { getTeamContext } from '@/lib/team-auth'
import { listVisibleAccounts } from '@/lib/team-data'

// A short address for one account (used in emails): it opens the agency page on that account.
export default async function TeamAccountPage({ params }: { params: Promise<{ accountId: string }> }) {
  if (!(await getTeamContext())) redirect('/team/login')
  const { accountId } = await params
  const account = (await listVisibleAccounts()).find((a) => a.id === accountId)
  if (!account) notFound()
  redirect(`/team/agencies/${account.agency_id}?account=${account.id}`)
}
