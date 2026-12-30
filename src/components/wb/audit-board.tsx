'use client'

import { Fragment, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { parseBoardState } from '@/lib/board-query'
import { AUDIT_STATUSES, auditCounts, auditGroups, auditInTab, auditMatchesDate, auditOpen, type AuditRow } from '@/lib/audit-board'
import { dueLabel, type BoardTab, type DateFilter } from '@/lib/work-board'
import { StatusIcon } from '../team-ui'
import './board.css'
import './board.generated.css'

// The Audits page table, built to its approved mockup. Class names are the mockup's own.

const TABS: [BoardTab, string][] = [['prog', 'In Progress'], ['sched', 'Scheduled'], ['all', 'All'], ['done', 'Completed']]
const DATES: [DateFilter, string][] = [['any', 'Any'], ['overdue', 'Overdue'], ['today', 'Today'], ['week', 'Next 7 days'], ['none', 'No date']]
const COLS: [string, string, number][] = [['t', 'Project', 34], ['c', 'Account', 28], ['p', 'Progress', 18], ['d', 'Due', 20]]

const stroke = { fill: 'none', stroke: 'currentColor', strokeLinecap: 'round', strokeLinejoin: 'round' } as const

export function AuditBoard({ rows, today, statuses }: {
  rows: AuditRow[]
  today: string
  statuses: { key: string; label: string; color: string }[]
}) {
  const router = useRouter()
  // The view comes from the address, so going back from a project returns to it.
  const params = useSearchParams()
  const [f, setF] = useState(() => {
    const s = parseBoardState(Object.fromEntries(params), false)
    return { tab: s.tab, date: s.date, st: s.st }
  })
  const [open, setOpen] = useState(false)
  const [closed, setClosed] = useState<Record<string, boolean>>({})
  const tools = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const p = new URLSearchParams()
    if (f.tab !== 'prog') p.set('tab', f.tab)
    if (f.date !== 'any') p.set('date', f.date)
    if (f.st.length) p.set('st', f.st.join(','))
    const q = p.toString()
    window.history.replaceState(null, '', q ? `?${q}` : window.location.pathname)
  }, [f])

  useEffect(() => {
    if (!open) return
    const away = (e: MouseEvent) => {
      if (!tools.current?.contains(e.target as Node)) setOpen(false)
    }
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('mousedown', away)
    document.addEventListener('keydown', esc)
    return () => {
      document.removeEventListener('mousedown', away)
      document.removeEventListener('keydown', esc)
    }
  }, [open])

  const status = (key: string) => statuses.find((s) => s.key === key)
  const counts = auditCounts(rows, today)
  const shown = rows.filter(
    (r) => auditInTab(r, f.tab) && auditMatchesDate(r, f.date, today) && (!f.st.length || f.st.includes(r.status)),
  )
  const groups = auditGroups(shown)

  const cards: [string, string, number, boolean][] = [
    ['overdue', 'Overdue', counts.overdue, true],
    ['today', 'Due today', counts.today, false],
    ['week', 'This week', counts.week, false],
    ['sched', 'Scheduled', counts.sched, false],
  ]
  // A date tile opens All; the Scheduled tile opens the Scheduled tab. Clicking again goes back.
  const pickCard = (k: string) =>
    setF((s) => {
      if (k === 'sched') return { ...s, date: 'any', tab: s.tab === 'sched' ? 'prog' : 'sched' }
      const date = s.date === k ? 'any' : (k as DateFilter)
      return { ...s, date, tab: date === 'any' ? 'prog' : 'all' }
    })

  const opt = (on: boolean, text: string, click: () => void, key: string) => (
    <button type="button" key={key} className={`opt${on ? ' on' : ''}`} aria-pressed={on} onClick={click}>
      {text}
    </button>
  )

  return (
    <>
      <div className="cards">
        {cards.map(([k, text, n, red]) => {
          const on = k === 'sched' ? f.tab === 'sched' : f.date === k
          return (
            <button type="button" key={k} className={`card${on ? ' on' : ''}`} aria-pressed={on} onClick={() => pickCard(k)}>
              <div className="k">{text}</div>
              <div className={`n${red ? ' red' : ''}`}>{n}</div>
            </button>
          )
        })}
      </div>

      <div className="tabs">
        <div className="seg">
          {TABS.map(([k, text]) => (
            <button type="button" key={k} className={`tab${f.tab === k ? ' on' : ''}`} aria-pressed={f.tab === k} onClick={() => setF((s) => ({ ...s, tab: k }))}>
              {text}<span className="c">{counts[k]}</span>
            </button>
          ))}
        </div>
        <span className="sp" />
        <div className="tools" ref={tools}>
          <div className="fwrap">
            <button type="button" className={`fbtn${open ? ' open' : ''}${f.date !== 'any' || f.st.length ? ' act' : ''}`} aria-label="Filter" title="Filter" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
              <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" aria-hidden><path d="M4 7h10M18 7h2M4 17h2M10 17h10" /><circle cx="16" cy="7" r="2" /><circle cx="8" cy="17" r="2" /></svg>
            </button>
            <div className={`pop${open ? ' show' : ''}`}>
              <div className="grp">
                <div className="gl">Due</div>
                <div className="opts">{DATES.map(([v, text]) => opt(f.date === v, text, () => setF((s) => ({ ...s, date: s.date === v ? 'any' : v })), v))}</div>
              </div>
              <div className="grp">
                <div className="gl">Status</div>
                <div className="opts">
                  {AUDIT_STATUSES.map((k) =>
                    opt(f.st.includes(k), status(k)?.label ?? k, () => setF((s) => ({ ...s, st: s.st.includes(k) ? s.st.filter((x) => x !== k) : [...s.st, k] })), k),
                  )}
                </div>
              </div>
              <button type="button" className="clr" onClick={() => setF((s) => ({ ...s, date: 'any', st: [] }))}>Clear all</button>
            </div>
          </div>
        </div>
      </div>

      <table>
        <colgroup>{COLS.map(([k, , w]) => <col key={k} style={{ width: `${w}%` }} />)}</colgroup>
        <tbody>
          {groups.length === 0 && (
            <tr className="empty"><td colSpan={COLS.length}>Nothing matches these filters.</td></tr>
          )}
          {groups.map((g, i) => {
            const shut = !!closed[g.key]
            const flip = () => setClosed((c) => ({ ...c, [g.key]: !shut }))
            return (
              <Fragment key={g.key}>
                {i > 0 && <tr className="gap"><td colSpan={COLS.length} /></tr>}
                <tr className={`grow t-${status(g.key)?.color ?? 'gray'}${shut ? ' closed' : ''}`} onClick={flip}>
                  <td colSpan={COLS.length}>
                    <div className="band" role="button" tabIndex={0} aria-expanded={!shut} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); flip() } }}>
                      <span className="caret"><svg viewBox="0 0 24 24" width="12" height="12" fill="currentColor" aria-hidden><path d="M5 8h14l-7 8z" /></svg></span>
                      <span className="gico"><StatusIcon statusKey={g.key} /></span>
                      <span className="gname">{status(g.key)?.label ?? g.key}</span>
                      <span className="gcnt">{g.rows.length}</span>
                    </div>
                  </td>
                </tr>
                {!shut && (
                  <tr className="colh">
                    {COLS.map(([k, text]) => (
                      <th key={k} className={k === 'd' ? 'r' : undefined}>
                        {k === 'd' ? (
                          <span className="srt" title="Sorted by due date, earliest first. Projects with no date come last.">
                            {text}
                            <svg className="sortm" viewBox="0 0 24 24" width="11" height="11" strokeWidth="2.6" {...stroke} aria-hidden><path d="M12 19V5M6 11l6-6 6 6" /></svg>
                          </span>
                        ) : text}
                      </th>
                    ))}
                  </tr>
                )}
                {!shut &&
                  g.rows.map((r) => (
                    <tr
                      key={r.id}
                      className="item"
                      onClick={(e) => {
                        if (!(e.target as HTMLElement).closest('a')) router.push(r.href)
                      }}
                    >
                      <td><Link className="ttl" href={r.href}>{r.title}</Link></td>
                      <td>
                        <Link className="acct" href={r.accountHref} title="Open agency page">{r.accountName}</Link>
                        <span className="ag">{r.agencyName}</span>
                      </td>
                      <td>
                        {r.status === 'scheduled' ? (
                          <span className="dash">—</span>
                        ) : (
                          <span className="pc">
                            <span className="pbar"><i style={{ width: `${r.total ? Math.round((r.done / r.total) * 100) : 0}%` }} /></span>
                            {r.done} of {r.total}
                          </span>
                        )}
                      </td>
                      <td className="r">
                        {r.due ? (
                          <span className={r.due === today ? 'due td' : r.due < today && auditOpen(r) ? 'due od' : 'due'}>{dueLabel(r.due, today)}</span>
                        ) : (
                          <span className="dash">—</span>
                        )}
                      </td>
                    </tr>
                  ))}
              </Fragment>
            )
          })}
        </tbody>
      </table>
    </>
  )
}
