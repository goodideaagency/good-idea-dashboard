import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'
import { getTeamContext } from '@/lib/team-auth'
import { getInternalTask, listInternalStatusKeys, listStaffDirectory, listStatuses, listVisibleAccounts, listVisibleAgencies } from '@/lib/team-data'
import { formatDateTime, formatDueDate, isOverdue, pillClass, serviceLabel, todayInBusinessTime } from '@/lib/team-projects'
import { AutoSubmitDate, AutoSubmitSelect } from '@/components/auto-submit'
import { WorkPanel } from '@/components/work-panel'
import { setTaskAssignee, setTaskDueDate, setTaskStatus } from '../../work-actions'

const fieldCls =
  'mt-1 w-full border border-[#e7e2d3] bg-white px-2 py-1.5 text-sm text-gray-900 outline-none focus:border-gray-900 disabled:bg-gray-50 disabled:text-gray-500'
const labelCls = 'block text-xs font-medium uppercase tracking-wide text-gray-500 font-mono'

export default async function TeamTaskPage({
  params,
  searchParams,
}: {
  params: Promise<{ taskId: string }>
  searchParams: Promise<{ error?: string; saved?: string }>
}) {
  const ctx = await getTeamContext()
  if (!ctx) redirect('/team/login')
  const { taskId } = await params
  const { error, saved } = await searchParams
  if (!/^[0-9a-f-]{36}$/i.test(taskId)) notFound()

  const task = await getInternalTask(taskId)
  if (!task) notFound()

  const [statuses, keys, staff, accounts, agencies] = await Promise.all([
    listStatuses('internal'),
    listInternalStatusKeys(),
    listStaffDirectory(),
    listVisibleAccounts(),
    listVisibleAgencies(),
  ])
  const today = todayInBusinessTime()
  const status = statuses.find((s) => s.id === task.status_id)
  const canEdit = ctx.can('edit_internal_work')
  const canManage = ctx.can('assign_and_set_due')
  const overdue = task.due_date !== null && isOverdue(task.due_date, today) && keys[task.status_id] !== 'complete'
  const account = accounts.find((a) => a.id === task.account_id)
  const agency = agencies.find((a) => a.id === task.agency_id)

  return (
    <div>
      <p className="text-sm text-gray-500">
        <Link href="/team/tasks" className="underline underline-offset-2">
          Tasks
        </Link>
        {' / '}
        {agency?.name ?? 'Agency'} / {account?.name ?? 'Client'}
      </p>
      <div className="mt-2 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl">{task.title}</h1>
          <p className="mt-1 text-sm text-gray-500">
            {task.origin === 'audit' ? `Account audit · ${serviceLabel(task.origin_service_key)}` : 'Task added by hand'}
            {task.audience === 'account_manager_up' ? ' · account managers and admins only' : ''}
          </p>
        </div>
        {status && (
          <span className={`inline-block rounded-full px-3 py-1 font-mono text-xs uppercase tracking-wide ${pillClass(status.color)}`}>
            {status.label}
          </span>
        )}
      </div>

      {error && <p className="mt-4 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      {saved && !error && <p className="mt-4 bg-green-50 px-3 py-2 text-sm text-green-800">{saved}</p>}

      <section className="mt-8 max-w-2xl border border-dashed border-gray-400 bg-[#fbf9f1] p-5">
        <p className="font-mono text-[10px] uppercase tracking-wide text-gray-500">Team only. Agencies never see this.</p>
        <div className="mt-4 space-y-5">
          <form action={setTaskStatus}>
            <input type="hidden" name="task_id" value={task.id} />
            <label className={labelCls}>
              Status
              <AutoSubmitSelect name="status_id" defaultValue={task.status_id} disabled={!canEdit} className={fieldCls}>
                {statuses.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.label}
                  </option>
                ))}
              </AutoSubmitSelect>
            </label>
            <noscript>
              <button type="submit" className="mt-2 border border-[#e7e2d3] bg-white px-3 py-1.5 text-xs font-semibold">
                Save status
              </button>
            </noscript>
          </form>

          <form action={setTaskDueDate}>
            <input type="hidden" name="task_id" value={task.id} />
            <label className={labelCls}>
              Due date{' '}
              {task.due_date && (
                <span className={`ml-1 normal-case tracking-normal ${overdue ? 'font-semibold text-red-700' : 'text-gray-500'}`}>
                  {formatDueDate(task.due_date, today)}
                  {overdue ? ' (overdue)' : ''}
                </span>
              )}
              <AutoSubmitDate name="due" defaultValue={task.due_date} disabled={!canManage} className={fieldCls} />
            </label>
            <noscript>
              <button type="submit" className="mt-2 border border-[#e7e2d3] bg-white px-3 py-1.5 text-xs font-semibold">
                Save due date
              </button>
            </noscript>
          </form>

          <form action={setTaskAssignee}>
            <input type="hidden" name="task_id" value={task.id} />
            <label className={labelCls}>
              Assigned to
              <AutoSubmitSelect name="assignee_id" defaultValue={task.assignee_user_id ?? ''} disabled={!canManage} className={fieldCls}>
                <option value="">Nobody</option>
                {staff.map((s) => (
                  <option key={s.user_id} value={s.user_id}>
                    {s.display_name}
                  </option>
                ))}
              </AutoSubmitSelect>
            </label>
            <noscript>
              <button type="submit" className="mt-2 border border-[#e7e2d3] bg-white px-3 py-1.5 text-xs font-semibold">
                Save
              </button>
            </noscript>
          </form>

          <WorkPanel
            target={{ taskId: task.id }}
            dueDate={task.due_date}
            today={today}
            canWork={canEdit}
            isAdmin={ctx.can('manage_forms_and_recurrence')}
          />
        </div>
      </section>

      <p className="mt-8 text-xs text-gray-500">Created {formatDateTime(task.created_at)}</p>
    </div>
  )
}
