import Link from 'next/link'
import { redirect } from 'next/navigation'
import { getTeamContext } from '@/lib/team-auth'
import { listInternalStatusKeys, listInternalTasks, listStatuses, listVisibleAccounts, listVisibleAgencies } from '@/lib/team-data'
import { formatDueDate, isOverdue, pillClass, serviceLabel, todayInBusinessTime } from '@/lib/team-projects'
import { createInternalTask } from '../work-actions'

const fieldCls =
  'mt-1 w-full border border-[#e7e2d3] bg-white px-2 py-1.5 text-sm text-gray-900 outline-none focus:border-gray-900'
const smallBtn = 'border border-[#e7e2d3] bg-white px-3 py-1.5 text-xs font-semibold text-gray-800 hover:bg-[#f6f1e4]'

export default async function TeamTasksPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const ctx = await getTeamContext()
  if (!ctx) redirect('/team/login')
  const { error } = await searchParams

  const [tasks, accounts, agencies, statuses, keys] = await Promise.all([
    listInternalTasks(),
    listVisibleAccounts(),
    listVisibleAgencies(),
    listStatuses('internal'),
    listInternalStatusKeys(),
  ])
  const today = todayInBusinessTime()
  const accountName = new Map(accounts.map((a) => [a.id, a.name]))
  const agencyName = new Map(agencies.map((a) => [a.id, a.name]))
  const statusById = new Map(statuses.map((s) => [s.id, s]))
  const canCreate = ctx.can('assign_and_set_due')

  const open = tasks.filter((t) => keys[t.status_id] !== 'complete')
  const done = tasks.filter((t) => keys[t.status_id] === 'complete')

  return (
    <div>
      <h1 className="text-2xl">Tasks</h1>
      <p className="mt-1 text-sm text-gray-500">
        Internal work that is not a client project: the recurring account audits and anything you add by hand. The agency never sees these.
      </p>
      {error && <p className="mt-4 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}

      {open.length === 0 ? (
        <p className="mt-8 text-sm text-gray-500">No open tasks.</p>
      ) : (
        <div className="mt-6 overflow-x-auto border border-[#ece7d8]">
          <table className="w-full min-w-[560px] text-left text-sm">
            <thead className="bg-[#f9f6ec] font-mono text-[11px] uppercase tracking-wide text-gray-500">
              <tr>
                <th className="px-3 py-2">Task</th>
                <th className="px-3 py-2">Client</th>
                <th className="px-3 py-2">Status</th>
                <th className="px-3 py-2">Due</th>
              </tr>
            </thead>
            <tbody>
              {open.map((t) => {
                const st = statusById.get(t.status_id)
                const late = isOverdue(t.due_date, today)
                return (
                  <tr key={t.id} className="border-t border-[#ece7d8]">
                    <td className="px-3 py-2">
                      <Link href={`/team/tasks/${t.id}`} className="font-medium underline-offset-2 hover:underline">
                        {t.title}
                      </Link>
                      <div className="text-xs text-gray-500">
                        {t.origin === 'audit' ? `Audit · ${serviceLabel(t.origin_service_key)}` : 'Manual'}
                        {t.audience === 'account_manager_up' ? ' · account managers and admins' : ''}
                      </div>
                    </td>
                    <td className="px-3 py-2">
                      {accountName.get(t.account_id) ?? 'Client'}
                      <div className="text-xs text-gray-500">{agencyName.get(t.agency_id) ?? ''}</div>
                    </td>
                    <td className="px-3 py-2">
                      {st && (
                        <span className={`inline-block rounded-full px-2.5 py-0.5 font-mono text-[11px] uppercase tracking-wide ${pillClass(st.color)}`}>
                          {st.label}
                        </span>
                      )}
                    </td>
                    <td className={`px-3 py-2 ${late ? 'font-semibold text-red-700' : ''}`}>
                      {t.due_date ? formatDueDate(t.due_date, today) : ''}
                      {late ? ' (overdue)' : ''}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}

      {done.length > 0 && (
        <p className="mt-3 text-xs text-gray-500">
          {done.length} completed {done.length === 1 ? 'task is' : 'tasks are'} hidden. Open one from its client to see it.
        </p>
      )}

      {canCreate && accounts.length > 0 && (
        <form action={createInternalTask} className="mt-8 grid max-w-xl gap-3 border border-[#e7e2d3] bg-white p-4">
          <p className="font-mono text-xs uppercase tracking-wide text-gray-500">New task</p>
          <label className="text-xs font-medium text-gray-500">
            Title
            <input name="title" required maxLength={200} className={fieldCls} />
          </label>
          <label className="text-xs font-medium text-gray-500">
            Client
            <select name="account_id" required defaultValue="" className={fieldCls}>
              <option value="" disabled>
                Pick a client…
              </option>
              {accounts
                .filter((a) => !a.archived)
                .map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name} ({agencyName.get(a.agency_id) ?? ''})
                  </option>
                ))}
            </select>
          </label>
          <label className="text-xs font-medium text-gray-500">
            Due date (optional)
            <input name="due" type="date" className={fieldCls} />
          </label>
          <label className="text-xs font-medium text-gray-500">
            Who can see it
            <select name="audience" defaultValue="account_manager_up" className={fieldCls}>
              <option value="account_manager_up">Account managers and admins only</option>
              <option value="all_staff">Everyone on the team who can see that client</option>
            </select>
          </label>
          <div>
            <button type="submit" className={smallBtn}>
              Create task
            </button>
          </div>
        </form>
      )}
    </div>
  )
}
