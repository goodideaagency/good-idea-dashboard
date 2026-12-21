import Link from 'next/link'
import type { TeamProject } from '@/lib/team-projects'
import {
  groupItems, internalKey, dueOf, dueLabel, inTab, matchesDate, readyToClose, tabCounts, tileCounts,
  type BoardTab, type DateFilter, type GroupKind,
} from '@/lib/work-board'
import { Avatar, StatusIcon, StatusPill, TINT } from './team-ui'

// The table used by the Work page and the Agency page (one design, see the mockups). It is
// rendered on the server; the tabs, tiles and group menu are plain links that change the address,
// so there is no script to break and every view can be bookmarked.

export type BoardQuery = { tab: BoardTab; date: DateFilter; group: GroupKind }

const TABS: { key: BoardTab; label: string }[] = [
  { key: 'prog', label: 'In Progress' },
  { key: 'sched', label: 'Scheduled' },
  { key: 'all', label: 'All' },
  { key: 'done', label: 'Completed' },
]
const GROUPS: { key: GroupKind; label: string }[] = [
  { key: 'cs', label: 'Client status' },
  { key: 'is', label: 'Internal status' },
  { key: 'acct', label: 'Account' },
]

export function parseBoardQuery(sp: { tab?: string; date?: string; group?: string }, adsRole: boolean): BoardQuery {
  const tab = (['prog', 'sched', 'all', 'done'] as const).find((t) => t === sp.tab) ?? 'prog'
  const date = (['overdue', 'today', 'week', 'none'] as const).find((d) => d === sp.date) ?? 'any'
  const group = (['cs', 'is', 'acct'] as const).find((g) => g === sp.group) ?? (adsRole ? 'is' : 'cs')
  return { tab, date, group: adsRole && group === 'cs' ? 'is' : group }
}

function CaretIcon() {
  return (
    <svg viewBox="0 0 24 24" width="14" height="14" fill="none" aria-hidden className="flex-none transition-transform group-open:rotate-90">
      <path d="M9 6l6 6-6 6" stroke="#6b7280" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

export function WorkBoard({
  items, today, adsRole, basePath, q, extraParams, showAccountLink = true,
}: {
  items: TeamProject[]
  today: string
  adsRole: boolean
  basePath: string
  q: BoardQuery
  extraParams?: Record<string, string>
  showAccountLink?: boolean
}) {
  const href = (over: Partial<Record<'tab' | 'date' | 'group', string>>) => {
    const p = new URLSearchParams(extraParams)
    const next = { tab: q.tab, date: q.date, group: q.group, ...over }
    if (next.tab !== 'prog') p.set('tab', next.tab)
    if (next.date !== 'any') p.set('date', next.date)
    const defaultGroup = adsRole ? 'is' : 'cs'
    if (next.group !== defaultGroup) p.set('group', next.group)
    const s = p.toString()
    return s ? `${basePath}?${s}` : basePath
  }

  const counts = tabCounts(items)
  const tiles = tileCounts(items, today)
  const shown = items.filter((p) => inTab(p, q.tab) && matchesDate(p, q.date, today))
  const groups = groupItems(shown, q.group)

  const cols = adsRole
    ? 'minmax(0,2.4fr) minmax(0,1.6fr) 150px minmax(0,1fr) 110px'
    : 'minmax(0,2.2fr) minmax(0,1.5fr) 150px 150px minmax(0,1fr) 110px'
  const labels = adsRole
    ? ['Project', 'Account', 'Status', 'Owner', 'Due']
    : ['Project', 'Account', 'Client status', 'Internal status', 'Owner', 'Due']

  const tileList: { key: DateFilter | 'reviewing'; label: string; n: number; danger?: boolean }[] = [
    { key: 'overdue', label: 'Overdue', n: tiles.overdue, danger: tiles.overdue > 0 },
    { key: 'today', label: 'Due today', n: tiles.today },
    { key: 'week', label: 'This week', n: tiles.week },
    { key: 'reviewing', label: 'Reviewing', n: tiles.reviewing },
  ]

  return (
    <div>
      {/* Tiles: each opens the All tab filtered to that group of work, and again to clear it. */}
      <div className="mt-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {tileList.map((t) => {
          const isDate = t.key !== 'reviewing'
          const active = isDate && q.date === t.key
          const target = !isDate ? null : active ? href({ date: 'any', tab: 'prog' }) : href({ date: t.key, tab: 'all' })
          const body = (
            <>
              <p className="font-mono text-[12px] uppercase tracking-[.025em] text-gray-500">{t.label}</p>
              <p className={`mt-1 text-[28px] leading-none font-semibold ${t.danger ? 'text-[#c23b2e]' : 'text-gray-900'}`}>{t.n}</p>
            </>
          )
          const cls = `block rounded-md border px-4 py-3 ${active ? 'border-gray-900' : 'border-[#e7e2d3]'} ${target ? 'hover:border-gray-900' : ''}`
          return target ? (
            <Link key={t.key} href={target} className={cls}>{body}</Link>
          ) : (
            <div key={t.key} className={cls}>{body}</div>
          )
        })}
      </div>

      {/* Tabs and group menu */}
      <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          {TABS.map((t) => (
            <Link
              key={t.key}
              href={href({ tab: t.key, date: 'any' })}
              className={`rounded px-3 py-1.5 text-sm font-medium ${q.tab === t.key ? 'bg-[#1a1a1a] text-white' : 'bg-white text-gray-700 ring-1 ring-inset ring-[#e7e2d3] hover:ring-gray-400'}`}
            >
              {t.label} <span className={q.tab === t.key ? 'text-white/70' : 'text-gray-400'}>{counts[t.key]}</span>
            </Link>
          ))}
          {q.date !== 'any' && (
            <Link href={href({ date: 'any' })} className="rounded px-3 py-1.5 text-sm text-gray-600 ring-1 ring-inset ring-[#e7e2d3] hover:ring-gray-400">
              Clear filter ×
            </Link>
          )}
        </div>
        {!adsRole && (
          <div className="flex items-center gap-2 text-sm text-gray-600">
            <span className="font-mono text-[12px] uppercase tracking-[.025em] text-gray-500">Group by</span>
            {GROUPS.map((g) => (
              <Link
                key={g.key}
                href={href({ group: g.key })}
                className={`rounded px-2.5 py-1 ${q.group === g.key ? 'bg-[#ece7d8] font-medium text-gray-900' : 'hover:bg-[#f6f1e4]'}`}
              >
                {g.label}
              </Link>
            ))}
          </div>
        )}
      </div>

      {groups.length === 0 ? (
        <p className="mt-10 text-sm text-gray-500">Nothing here{q.date !== 'any' ? ' for that filter' : ''}.</p>
      ) : (
        <div className="mt-4 space-y-5">
          {groups.map((g) => (
            <details key={g.key} open className="group">
              <summary
                className="flex cursor-pointer list-none items-center gap-2 rounded-md px-4 py-2.5 [&::-webkit-details-marker]:hidden"
                style={{ background: TINT[g.color] ?? TINT.gray }}
              >
                <CaretIcon />
                <StatusIcon statusKey={q.group === 'acct' ? 'account' : g.key} />
                <span className="text-sm font-semibold text-gray-900">{g.label}</span>
                <span className="text-sm text-gray-500">{g.projects.length}</span>
              </summary>
              <div
                className="grid gap-4 px-4 py-2 font-mono text-[11px] uppercase tracking-[.025em] text-gray-500"
                style={{ gridTemplateColumns: cols }}
              >
                {labels.map((l) => <span key={l}>{l}</span>)}
              </div>
              <ul>
                {g.projects.map((p) => {
                  const due = dueOf(p)
                  const overdue = !!due && due < today && !p.client_status_done && internalKey(p) !== 'complete'
                  const owner = p.internal_assignees[0]?.name ?? p.client_assignee_name
                  return (
                    <li
                      key={p.id}
                      className="relative grid items-center gap-4 rounded-md border-t border-[#f0ece0] px-4 hover:bg-[#fcfaf6] hover:ring-1 hover:ring-inset hover:ring-[#e7e2d3]"
                      style={{ gridTemplateColumns: cols, minHeight: 56 }}
                    >
                      <Link href={`/team/projects/${p.id}`} className="min-w-0 py-2 after:absolute after:inset-0">
                        <p className="truncate text-sm font-medium text-gray-900">{p.title}</p>
                      </Link>
                      <div className="min-w-0 py-2 text-sm">
                        <p className="truncate text-gray-900">{p.account_name}</p>
                        {showAccountLink ? (
                          <Link href={`/team/agencies/${p.agency_id}`} className="relative z-10 truncate text-xs text-gray-500 hover:text-gray-900 hover:underline">
                            {p.agency_name}
                          </Link>
                        ) : (
                          <p className="truncate text-xs text-gray-500">{p.agency_name}</p>
                        )}
                      </div>
                      {!adsRole && (
                        <div>
                          <StatusPill color={p.client_status_color} label={p.client_status_label} />
                          {readyToClose(p) && (
                            <p className="mt-1 font-mono text-[10px] uppercase tracking-wide text-[#8a5a00]">Ready to close</p>
                          )}
                        </div>
                      )}
                      <div>
                        <StatusPill light color={p.internal_status_color ?? 'gray'} label={p.internal_status_label ?? '—'} />
                      </div>
                      <div className="flex min-w-0 items-center gap-2 text-sm text-gray-700">
                        {owner ? (<><Avatar name={owner} size={24} /><span className="truncate">{owner}</span></>) : <span className="text-gray-400">—</span>}
                      </div>
                      <div className={`text-sm ${overdue ? 'font-medium text-[#c23b2e]' : 'text-gray-700'}`}>
                        {due ? dueLabel(due, today) : <span className="text-gray-400">—</span>}
                      </div>
                    </li>
                  )
                })}
              </ul>
            </details>
          ))}
        </div>
      )}
    </div>
  )
}
