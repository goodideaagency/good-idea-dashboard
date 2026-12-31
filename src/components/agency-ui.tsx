import Link from 'next/link'
import type { ReactNode } from 'react'
import type { IncompleteForm, ProjectTask } from '@/lib/projects'
import { dueLabel } from '@/lib/work-board'
import { todayInBusinessTime } from '@/lib/team-projects'
import { StatusPill } from './status-pill'
import { StatusIcon, TINT } from './team-ui'

// The agency side's shared pieces, in the same design system as the team workspace (approved
// mockups in docs/projects/clickup-replacement/design): tinted group bands with a caret, icon and
// count, column labels under each band, light row dividers, whole-row links, and flat white tiles.

type Band = { color: string; icon: string }

// The status words an agency sees, mapped to the band colour and icon used on the team side.
export function bandFor(status: string): Band {
  switch (status.toLowerCase()) {
    case 'scoping': return { color: 'purple', icon: 'scoping' }
    case 'queue':
    case 'to do': return { color: 'gray', icon: 'to_do' }
    case 'in progress': return { color: 'green', icon: 'in_progress' }
    case 'reviewing':
    case 'revising': return { color: 'amber', icon: 'reviewing' }
    case 'ongoing': return { color: 'teal', icon: 'ongoing' }
    case 'complete': return { color: 'green', icon: 'complete' }
    default: return { color: 'gray', icon: 'to_do' }
  }
}

export const COLS = 'minmax(0,2.4fr) minmax(0,1.6fr) 150px minmax(0,1.4fr) 110px'
const FORM_COLS = 'minmax(0,2.4fr) minmax(0,1.6fr) 150px 140px'

function Caret() {
  return (
    <svg viewBox="0 0 24 24" width="14" height="14" fill="none" aria-hidden className="flex-none transition-transform group-open:rotate-90">
      <path d="M9 6l6 6-6 6" stroke="#6b7280" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

// A collapsible tinted band. Everything under it (labels and rows) hides when it is closed.
export function BandSection({
  title, color, icon, count, defaultOpen = true, children,
}: { title: string; color: string; icon: string; count: number; defaultOpen?: boolean; children: ReactNode }) {
  return (
    <details open={defaultOpen} className="group mt-6 first:mt-8">
      <summary
        className="flex cursor-pointer list-none items-center gap-2 rounded-md px-4 py-2.5 [&::-webkit-details-marker]:hidden"
        style={{ background: TINT[color] ?? TINT.gray }}
      >
        <Caret />
        <StatusIcon statusKey={icon} />
        <span className="text-sm font-semibold text-gray-900">{title}</span>
        <span className="text-sm text-gray-500">{count}</span>
      </summary>
      <div className="overflow-x-auto">
        <div className="min-w-[720px]">{children}</div>
      </div>
    </details>
  )
}

function ColumnLabels({ labels, cols }: { labels: string[]; cols: string }) {
  return (
    <div className="grid gap-4 px-4 py-2 font-mono text-[11px] uppercase tracking-[.025em] text-gray-500" style={{ gridTemplateColumns: cols }}>
      {labels.map((l) => <span key={l}>{l}</span>)}
    </div>
  )
}

const rowCls =
  'relative grid items-center gap-4 rounded-md border-t border-[#f0ece0] px-4 hover:bg-[#fcfaf6] hover:ring-1 hover:ring-inset hover:ring-[#e7e2d3]'

export function ProjectBand({
  title, status, rows, today, defaultOpen = true,
}: { title: string; status: string; rows: ProjectTask[]; today: string; defaultOpen?: boolean }) {
  if (rows.length === 0) return null
  const b = bandFor(status)
  return (
    <BandSection title={title} color={b.color} icon={b.icon} count={rows.length} defaultOpen={defaultOpen}>
      <ColumnLabels labels={['Service', 'Account', 'Status', 'Assigned to', 'Due']} cols={COLS} />
      <ul>
        {rows.map((t) => (
          <li key={t.id} className={rowCls} style={{ gridTemplateColumns: COLS, minHeight: 56 }}>
            <Link href={`/dashboard/projects/${t.id}`} className="min-w-0 py-2 after:absolute after:inset-0">
              <p className="truncate text-sm font-medium text-gray-900">{t.name}</p>
            </Link>
            <p className="truncate py-2 text-sm text-gray-700">{t.accountName}</p>
            <div><StatusPill status={t.status} color={t.statusColor} /></div>
            <p className="truncate text-sm text-gray-700">{t.assignees.length > 0 ? t.assignees.join(', ') : 'Unassigned'}</p>
            <p className="text-sm text-gray-700">{t.dueDate ? dueLabel(t.dueDate.slice(0, 10), today) : <span className="text-gray-400">—</span>}</p>
          </li>
        ))}
      </ul>
    </BandSection>
  )
}

// Forms that still need finishing (a draft, or a paid service whose form was never opened).
export function IncompleteFormsBand({ rows, today }: { rows: IncompleteForm[]; today: string }) {
  if (rows.length === 0) return null
  return (
    <BandSection title="Needs Completion" color="amber" icon="reviewing" count={rows.length}>
      <ColumnLabels labels={['Form', 'Account', 'Status', 'Last updated']} cols={FORM_COLS} />
      <ul>
        {rows.map((r, i) => (
          <li key={i} className={rowCls} style={{ gridTemplateColumns: FORM_COLS, minHeight: 56 }}>
            <Link href={r.href} className="min-w-0 py-2 after:absolute after:inset-0">
              <p className="truncate text-sm font-medium text-gray-900">{r.label}</p>
            </Link>
            <p className="truncate text-sm text-gray-700">{r.accountName}</p>
            <div>
              <span className={`inline-block rounded-full px-3 py-1 font-mono text-[12px] uppercase leading-4 tracking-[.025em] ring-1 ring-inset ${r.status === 'draft' ? 'bg-[#f1f2f4] text-[#4b5563] ring-[#e1e4e8]' : 'bg-[#fdf3dc] text-[#8a5a00] ring-[#f5e1b0]'}`}>
                {r.status === 'draft' ? 'Draft' : 'Not started'}
              </span>
            </div>
            <p className="text-sm text-gray-700">{r.updatedAt ? dueLabel(todayInBusinessTime(new Date(r.updatedAt)), today) : <span className="text-gray-400">—</span>}</p>
          </li>
        ))}
      </ul>
    </BandSection>
  )
}

// Ongoing services as flat white tiles (no tinted fill, no heavy ring).
export function OngoingTiles({ rows, columns = 'lg:grid-cols-3', showOwner = false }: { rows: ProjectTask[]; columns?: string; showOwner?: boolean }) {
  if (rows.length === 0) return null
  return (
    <div className="mt-8">
      <p className="font-mono text-[12px] uppercase tracking-[.025em] text-gray-500">Ongoing services</p>
      <div className={`mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 ${columns}`}>
        {rows.map((t) => (
          <div key={t.id} className="flex flex-col justify-between rounded-md border border-[#e7e2d3] bg-white p-5">
            <div>
              <p className="text-base font-semibold text-gray-900">{t.accountName}</p>
              <p className="mt-1 text-sm text-gray-600">{t.name}</p>
              {showOwner && <p className="mt-1 text-xs text-gray-500">{t.assignees.length > 0 ? t.assignees.join(', ') : 'Unassigned'}</p>}
              <div className="mt-3"><StatusPill status={t.status} color={t.statusColor} /></div>
            </div>
            <Link
              href={`/dashboard/projects/${t.id}`}
              className="mt-6 flex items-center justify-center gap-2 rounded bg-[#1a1a1a] px-4 py-2.5 text-sm font-semibold text-white hover:brightness-110"
            >
              Open <span aria-hidden="true">→</span>
            </Link>
          </div>
        ))}
      </div>
    </div>
  )
}
