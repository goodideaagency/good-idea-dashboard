import Link from 'next/link'
import { redirect } from 'next/navigation'
import { getTeamContext } from '@/lib/team-auth'
import { listStaffDirectory, listStatuses, listTeamProjects, listVisibleAgencies } from '@/lib/team-data'
import {
  GROUP_OPTIONS,
  SORT_OPTIONS,
  filterProjects,
  formatDueDate,
  groupProjects,
  isOverdue,
  parseGroupBy,
  parseSortBy,
  pillClass,
  serviceLabel,
  sortProjects,
  todayInBusinessTime,
  type TeamProject,
} from '@/lib/team-projects'

const selectCls =
  'mt-1 w-full border border-[#e7e2d3] bg-white px-2 py-1.5 text-sm text-gray-900 outline-none focus:border-gray-900'

type Search = {
  group?: string
  sort?: string
  agency?: string
  status?: string
  assignee?: string
  q?: string
  hide?: string
}

export default async function TeamProjectsPage({ searchParams }: { searchParams: Promise<Search> }) {
  const ctx = await getTeamContext()
  if (!ctx) redirect('/team/login')
  const sp = await searchParams

  const group = parseGroupBy(sp.group)
  const sort = parseSortBy(sp.sort)
  const filters = {
    agency: sp.agency || null,
    status: sp.status || null,
    assignee: sp.assignee || null,
    q: sp.q || null,
    hideDone: sp.hide === '1',
  }

  const [projects, agencies, statuses, staff] = await Promise.all([
    listTeamProjects(),
    listVisibleAgencies(),
    listStatuses('client'),
    listStaffDirectory(),
  ])

  const today = todayInBusinessTime()
  const visible = sortProjects(filterProjects(projects, filters, ctx.userId), sort)
  const groups = groupProjects(visible, group)
  const showInternal = ctx.can('view_internal')
  const filtered = Boolean(filters.agency || filters.status || filters.assignee || filters.q || filters.hideDone)
  const selectedAgency = agencies.find((a) => a.id === filters.agency)

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl">{selectedAgency ? selectedAgency.name : 'Projects'}</h1>
          <p className="mt-1 text-sm text-gray-500">
            {visible.length} {visible.length === 1 ? 'project' : 'projects'}
            {filtered && projects.length !== visible.length ? ` of ${projects.length}` : ''}
            {selectedAgency && (
              <>
                {' · '}
                <Link href="/team" className="underline underline-offset-2">
                  all agencies
                </Link>
              </>
            )}
          </p>
        </div>
        {ctx.can('assign_and_set_due') && (
          <Link
            href="/team/projects/new"
            className="bg-[#f7cf4a] px-4 py-2 text-sm font-semibold text-black hover:brightness-95"
          >
            + New project
          </Link>
        )}
      </div>

      <form method="get" className="mt-6 grid gap-3 border border-[#ece7d8] bg-[#fbf9f1] p-4 sm:grid-cols-2 lg:grid-cols-6">
        <label className="block text-xs font-medium text-gray-600 lg:col-span-2">
          Search
          <input
            name="q"
            defaultValue={sp.q ?? ''}
            placeholder="Title, client or agency"
            className={selectCls}
          />
        </label>
        <label className="block text-xs font-medium text-gray-600">
          Agency
          <select name="agency" defaultValue={sp.agency ?? ''} className={selectCls}>
            <option value="">All agencies</option>
            {agencies.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
        </label>
        <label className="block text-xs font-medium text-gray-600">
          Status
          <select name="status" defaultValue={sp.status ?? ''} className={selectCls}>
            <option value="">Any status</option>
            {statuses.map((s) => (
              <option key={s.id} value={s.key}>
                {s.label}
              </option>
            ))}
          </select>
        </label>
        <label className="block text-xs font-medium text-gray-600">
          Assigned to
          <select name="assignee" defaultValue={sp.assignee ?? ''} className={selectCls}>
            <option value="">Anyone</option>
            <option value="me">Me</option>
            <option value="none">Nobody yet</option>
            {staff.map((s) => (
              <option key={s.user_id} value={s.user_id}>
                {s.display_name}
              </option>
            ))}
          </select>
        </label>
        <label className="block text-xs font-medium text-gray-600">
          Group by
          <select name="group" defaultValue={group} className={selectCls}>
            {GROUP_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </label>
        <label className="block text-xs font-medium text-gray-600">
          Sort by
          <select name="sort" defaultValue={sort} className={selectCls}>
            {SORT_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </label>
        <label className="flex items-end gap-2 pb-1.5 text-sm text-gray-700">
          <input type="checkbox" name="hide" value="1" defaultChecked={filters.hideDone} />
          Hide complete
        </label>
        <div className="flex items-end gap-3 sm:col-span-2 lg:col-span-3">
          <button type="submit" className="bg-gray-900 px-4 py-2 text-sm font-semibold text-white hover:bg-black">
            Apply
          </button>
          {filtered && (
            <Link href="/team" className="text-sm text-gray-600 underline underline-offset-2">
              Clear filters
            </Link>
          )}
        </div>
      </form>

      {groups.length === 0 ? (
        <p className="mt-10 text-sm text-gray-500">
          {projects.length === 0
            ? 'No projects yet. They will appear here once the team workspace has some.'
            : 'No projects match those filters.'}
        </p>
      ) : (
        <div className="mt-8 space-y-10">
          {groups.map((g) => (
            <section key={g.key}>
              <h2 className="flex items-center gap-2 text-base">
                {g.color ? (
                  <span className={`inline-block rounded-full px-3 py-1 font-mono text-xs uppercase tracking-wide ${pillClass(g.color)}`}>
                    {g.label}
                  </span>
                ) : (
                  g.label
                )}
                <span className="font-sans text-sm font-normal text-gray-500">{g.projects.length}</span>
              </h2>
              <div className="mt-3 overflow-x-auto border border-[#ece7d8]">
                <table className="w-full min-w-[820px] table-fixed text-left text-sm">
                  <thead className="bg-[#f9f6ec] font-mono text-[11px] uppercase tracking-wide text-gray-500">
                    <tr>
                      <th className="w-[28%] px-3 py-2 font-medium">Project</th>
                      <th className="w-[20%] px-3 py-2 font-medium">Client</th>
                      {group !== 'status' && <th className="px-3 py-2 font-medium">Client status</th>}
                      {showInternal && <th className="px-3 py-2 font-medium">Internal</th>}
                      <th className="px-3 py-2 font-medium">Due</th>
                      <th className="px-3 py-2 font-medium">People</th>
                    </tr>
                  </thead>
                  <tbody>
                    {g.projects.map((p) => (
                      <Row key={p.id} p={p} today={today} showStatus={group !== 'status'} showInternal={showInternal} showAgency={group !== 'agency'} />
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          ))}
        </div>
      )}
    </div>
  )
}

function Row({
  p,
  today,
  showStatus,
  showInternal,
  showAgency,
}: {
  p: TeamProject
  today: string
  showStatus: boolean
  showInternal: boolean
  showAgency: boolean
}) {
  const clientOverdue = !p.client_status_done && isOverdue(p.client_due_date, today)
  const internalOverdue = isOverdue(p.internal_due_date, today) && p.internal_status_key !== 'complete'
  return (
    <tr className="border-t border-[#ece7d8] align-top hover:bg-[#fbf9f1]">
      <td className="px-3 py-3">
        <Link href={`/team/projects/${p.id}`} className="font-medium text-gray-900 underline-offset-2 hover:underline">
          {p.title}
        </Link>
        {p.service_key && <p className="text-xs text-gray-500">{serviceLabel(p.service_key)}</p>}
      </td>
      <td className="px-3 py-3">
        <p className="text-gray-900">{p.account_name}</p>
        {showAgency && (
          <Link href={`/team?agency=${p.agency_id}`} className="text-xs text-gray-500 underline-offset-2 hover:underline">
            {p.agency_name}
          </Link>
        )}
      </td>
      {showStatus && (
        <td className="px-3 py-3">
          <span className={`inline-block rounded-full px-3 py-1 font-mono text-xs uppercase tracking-wide ${pillClass(p.client_status_color)}`}>
            {p.client_status_label}
          </span>
        </td>
      )}
      {showInternal && (
        <td className="px-3 py-3">
          {p.internal_status_label ? (
            <span className={`inline-block rounded-full px-3 py-1 font-mono text-xs uppercase tracking-wide ${pillClass(p.internal_status_color)}`}>
              {p.internal_status_label}
            </span>
          ) : (
            <span className="text-gray-400">—</span>
          )}
        </td>
      )}
      <td className="px-3 py-3 text-xs">
        {p.client_due_date && (
          <p className={clientOverdue ? 'font-semibold text-red-700' : 'text-gray-700'}>
            Client: {formatDueDate(p.client_due_date, today)}
            {clientOverdue ? ' (overdue)' : ''}
          </p>
        )}
        {showInternal && p.internal_due_date && (
          <p className={internalOverdue ? 'font-semibold text-red-700' : 'text-gray-700'}>
            Internal: {formatDueDate(p.internal_due_date, today)}
            {internalOverdue ? ' (overdue)' : ''}
          </p>
        )}
        {!p.client_due_date && !(showInternal && p.internal_due_date) && <span className="text-gray-400">—</span>}
      </td>
      <td className="px-3 py-3 text-xs text-gray-700">
        {p.client_assignee_name && <p>{p.client_assignee_name}</p>}
        {showInternal && p.internal_assignees.length > 0 && (
          <p className="text-gray-500">{p.internal_assignees.map((a) => a.name).join(', ')}</p>
        )}
        {!p.client_assignee_name && !(showInternal && p.internal_assignees.length > 0) && (
          <span className="text-gray-400">—</span>
        )}
      </td>
    </tr>
  )
}
