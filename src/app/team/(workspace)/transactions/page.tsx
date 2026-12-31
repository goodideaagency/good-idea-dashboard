import { redirect } from 'next/navigation'
import { getTeamContext } from '@/lib/team-auth'
import { todayInBusinessTime } from '@/lib/team-projects'
import { loadTransactions, type Transactions } from '@/lib/team-transactions'
import { readWindow } from '@/lib/transaction-rows'
import { TransactionBoard } from '@/components/wb/transaction-board'

export default async function TeamTransactionsPage({ searchParams }: { searchParams: Promise<{ range?: string; from?: string; to?: string }> }) {
  const ctx = await getTeamContext()
  if (!ctx) redirect('/team/login')
  if (ctx.role !== 'admin') redirect('/team')

  const today = todayInBusinessTime()
  const window = readWindow(await searchParams, today)
  let data: Transactions | null = null
  try {
    data = await loadTransactions(window)
  } catch (error) {
    console.error('transactions:', error instanceof Error ? error.message : error)
  }

  return (
    <div className="wb wb-work wb-tx">
      <TransactionBoard data={data} window={window} today={today} />
    </div>
  )
}
