'use client'

import { useEffect, useRef, useState, type ReactNode } from 'react'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { parseBoardState } from '@/lib/board-query'
import type { TeamProject, StatusDef } from '@/lib/team-projects'
import {
  CLIENT_ORDER, INTERNAL_ORDER, dueLabel, dueOf, groupItems, internalKey, ownerOf, passes, readyToClose,
  tabCounts, tileCounts, type BoardFilters, type BoardTab, type DateFilter, type GroupKind,
} from '@/lib/work-board'
import { Avatar, StatusIcon } from '../team-ui'
import './board.css'
import './board.generated.css'

// The table of the Work and Agency pages, built to the approved mockups
// (docs/projects/clickup-replacement/design). Class names are the mockups' own.

export type BoardState = BoardFilters & { group: GroupKind }

const TABS: [BoardTab, string][] = [['prog', 'In Progress'], ['sched', 'Scheduled'], ['all', 'All'], ['done', 'Completed']]
const DATES: [DateFilter, string][] = [['any', 'Any'], ['overdue', 'Overdue'], ['today', 'Today'], ['week', 'Next 7 days'], ['none', 'No date']]
const EMPTY = { date: 'any' as DateFilter, st: [] as string[], cs: [] as string[], ow: [] as string[] }

type Col = [key: string, label: string, width: number]

const stroke = { fill: 'none', stroke: 'currentColor', strokeLinecap: 'round', strokeLinejoin: 'round' } as const

export function Board({
  items, today, adsRole, variant, accountId = null, statuses, owners = [],
}: {
  items: TeamProject[]
  today: string
  adsRole: boolean
  variant: 'work' | 'agency'
  accountId?: string | null
  statuses: StatusDef[]
  owners?: { id: string; name: string }[]
}) {
  const router = useRouter()
  // The view comes from the address, so going back from a project returns to it.
  const params = useSearchParams()
  const [f, setF] = useState<BoardState>(() => parseBoardState(Object.fromEntries(params), adsRole))
  const [menu, setMenu] = useState<'group' | 'filter' | null>(null)
  const [closed, setClosed] = useState<Record<string, boolean>>({})
  const tools = useRef<HTMLDivElement>(null)

  // Keep the address in step, so going back from a project returns to the same view.
  useEffect(() => {
    const p = new URLSearchParams()
    if (accountId) p.set('account', accountId)
    if (f.tab !== 'prog') p.set('tab', f.tab)
    if (f.date !== 'any') p.set('date', f.date)
    if (f.group !== initialGroup(adsRole)) p.set('group', f.group)
    for (const k of ['st', 'cs', 'ow'] as const) if (f[k].length) p.set(k, f[k].join(','))
    const q = p.toString()
    // null (not the current state) is what tells Next.js about the new address
    window.history.replaceState(null, '', q ? `?${q}` : window.location.pathname)
  }, [f, accountId, adsRole])

  useEffect(() => {
    if (!menu) return
    const away = (e: MouseEvent) => {
      if (!tools.current?.contains(e.target as Node)) setMenu(null)
    }
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setMenu(null)
    document.addEventListener('mousedown', away)
    document.addEventListener('keydown', esc)
    return () => {
      document.removeEventListener('mousedown', away)
      document.removeEventListener('keydown', esc)
    }
  }, [menu])

  const label = (kind: 'client' | 'internal', key: string) => statuses.find((s) => s.kind === kind && s.key === key)?.label ?? key
  const base = accountId ? items.filter((p) => p.account_id === accountId) : items

  const tiles = tileCounts(base, today)
  const counts = tabCounts(base)
  const reviewOn = f.st.length === 1 && f.st[0] === 'reviewing'
  const cards: [string, string, number, boolean][] = [
    ['overdue', 'Overdue', tiles.overdue, true],
    ['today', 'Due today', tiles.today, false],
    ['week', 'This week', tiles.week, false],
    ['review', 'Reviewing', tiles.reviewing, false],
  ]
  // A tile shows its items across every status, so it opens All; turning it off returns to In Progress.
  const pickCard = (k: string) =>
    setF((s) => {
      const st = k === 'review' ? (s.st.length === 1 && s.st[0] === 'reviewing' ? [] : ['reviewing']) : s.st
      const date = k === 'review' ? s.date : s.date === k ? 'any' : (k as DateFilter)
      return { ...s, st, date, tab: date !== 'any' || st.length ? 'all' : 'prog' }
    })

  const grouping: [GroupKind, string][] =
    variant === 'work'
      ? [['cs', 'Client status'], ['is', 'Internal status']]
      : adsRole
        ? [['is', 'Status'], ['acct', 'Account']]
        : [['cs', 'Client status'], ['is', 'Internal status'], ['acct', 'Account']]
  const group = grouping.some(([k]) => k === f.group) ? f.group : 'is'

  let cols: Col[]
  if (variant === 'work') {
    cols = adsRole
      ? [['t', 'Project', 36], ['c', 'Account', 26], ['is', 'Internal status', 22], ['d', 'Due', 16]]
      : [['t', 'Project', 30], ['c', 'Account', 24], ['cs', 'Client status', 16], ['is', 'Internal status', 16], ['d', 'Due', 14]]
  } else {
    const all: Col[] = [['t', 'Project', 30], ['c', 'Account', 17], ['cs', 'Client status', 14], ['is', 'Internal status', 14], ['o', 'Owner', 15], ['d', 'Due', 10]]
    cols = all.filter(([k]) => !(k === 'c' && (group === 'acct' || accountId)) && !((k === 'o' || k === 'cs') && adsRole))
  }
  const total = cols.reduce((n, c) => n + c[2], 0)

  const shown = base.filter((p) => passes(p, f, today))
  const groups = groupItems(shown, group)

  const toggle = (key: 'st' | 'cs' | 'ow', v: string) =>
    setF((s) => ({ ...s, [key]: s[key].includes(v) ? s[key].filter((x) => x !== v) : [...s[key], v] }))
  const opt = (on: boolean, text: string, click: () => void, key: string) => (
    <button type="button" key={key} className={`opt${on ? ' on' : ''}`} aria-pressed={on} onClick={click}>
      {text}
    </button>
  )

  function cell(k: string, p: TeamProject): ReactNode {
    if (k === 't') return <td key={k}><Link className="ttl" href={`/team/projects/${p.id}`}>{p.title}</Link></td>
    if (k === 'c') {
      const href = `/team/agencies/${p.agency_id}?account=${p.account_id}`
      return (
        <td key={k}>
          <Link className="acct" href={href} title={variant === 'work' ? 'Open agency page' : 'Show only this account'}>{p.account_name}</Link>
          {variant === 'work' && <span className="ag">{p.agency_name}</span>}
        </td>
      )
    }
    if (k === 'cs')
      return (
        <td key={k}>
          <span className={`pill ${p.client_status_color}`}>{p.client_status_label}</span>
          {!adsRole && readyToClose(p) && (
            <span className="rtc" title="Finished on our side. An account manager closes it for the agency.">Ready to close</span>
          )}
        </td>
      )
    if (k === 'is')
      return (
        <td key={k}>
          {p.internal_status_label ? <span className={`pill l ${p.internal_status_color ?? 'gray'}`}>{p.internal_status_label}</span> : <span className="dash">—</span>}
        </td>
      )
    if (k === 'o') {
      const who = ownerOf(p)
      return <td key={k}>{who ? <span className="own"><Avatar name={who} size={24} />{who}</span> : <span className="dash">—</span>}</td>
    }
    const due = dueOf(p)
    const cls = due === today ? 'due td' : due && due < today && internalKey(p) !== 'complete' ? 'due od' : 'due'
    return <td key={k} className="r">{due ? <span className={cls}>{dueLabel(due, today)}</span> : <span className="dash">—</span>}</td>
  }

  return (
    <>
      <div className="cards">
        {cards.map(([k, text, n, red]) => {
          const on = k === 'review' ? reviewOn : f.date === k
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
          {!(variant === 'work' && adsRole) && (
            <div className="gwrap">
              <button type="button" className={`gbtn${menu === 'group' ? ' open' : ''}`} aria-expanded={menu === 'group'} onClick={() => setMenu((m) => (m === 'group' ? null : 'group'))}>
                <span className="gl2">Group</span>
                <span>{grouping.find(([k]) => k === group)?.[1]}</span>
                <svg viewBox="0 0 24 24" width="12" height="12" strokeWidth="2.5" {...stroke} aria-hidden><path d="M6 9l6 6 6-6" /></svg>
              </button>
              <div className={`gmenu${menu === 'group' ? ' show' : ''}`}>
                <div className="gh">Group by</div>
                {grouping.map(([k, text]) => (
                  <div key={k} role="button" tabIndex={0} className={`o${group === k ? ' on' : ''}`} onClick={() => { setF((s) => ({ ...s, group: k })); setMenu(null) }} onKeyDown={(e) => { if (e.key === 'Enter') { setF((s) => ({ ...s, group: k })); setMenu(null) } }}>
                    <span>{text}</span>
                    <span className="ck2"><svg viewBox="0 0 24 24" width="14" height="14" strokeWidth="2.5" {...stroke} aria-hidden><path d="M5 12l5 5 9-10" /></svg></span>
                  </div>
                ))}
              </div>
            </div>
          )}
          <div className="fwrap">
            <button type="button" className={`fbtn${menu === 'filter' ? ' open' : ''}${f.date !== 'any' || f.st.length || f.cs.length || f.ow.length ? ' act' : ''}`} aria-label="Filter" title="Filter" aria-expanded={menu === 'filter'} onClick={() => setMenu((m) => (m === 'filter' ? null : 'filter'))}>
              <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" aria-hidden><path d="M4 7h10M18 7h2M4 17h2M10 17h10" /><circle cx="16" cy="7" r="2" /><circle cx="8" cy="17" r="2" /></svg>
            </button>
            <div className={`pop${menu === 'filter' ? ' show' : ''}`}>
              <div className="grp">
                <div className="gl">Due</div>
                <div className="opts">{DATES.map(([v, text]) => opt(f.date === v, text, () => setF((s) => ({ ...s, date: s.date === v ? 'any' : v })), v))}</div>
              </div>
              <div className="grp">
                <div className="gl">{variant === 'agency' && !adsRole ? 'Internal status' : 'Status'}</div>
                <div className="opts">{INTERNAL_ORDER.map((k) => opt(f.st.includes(k), label('internal', k), () => toggle('st', k), k))}</div>
              </div>
              {!adsRole && (
                <div className="grp">
                  <div className="gl">Client status</div>
                  <div className="opts">{CLIENT_ORDER.map((k) => opt(f.cs.includes(k), label('client', k), () => toggle('cs', k), k))}</div>
                </div>
              )}
              {variant === 'agency' && !adsRole && owners.length > 0 && (
                <div className="grp">
                  <div className="gl">Owner</div>
                  <div className="opts">{owners.map((o) => opt(f.ow.includes(o.id), o.name.split(' ')[0], () => toggle('ow', o.id), o.id))}</div>
                </div>
              )}
              <button type="button" className="clr" onClick={() => setF((s) => ({ ...s, ...EMPTY }))}>Clear all</button>
            </div>
          </div>
        </div>
      </div>

      <table>
        <colgroup>{cols.map(([k, , w]) => <col key={k} style={{ width: `${((w / total) * 100).toFixed(2)}%` }} />)}</colgroup>
        <tbody>
          {groups.length === 0 && (
            <tr className="empty"><td colSpan={cols.length}>Nothing matches these filters.</td></tr>
          )}
          {groups.map((g, i) => {
            const ck = `${group}:${g.key}`
            const shut = !!closed[ck]
            const flip = () => setClosed((c) => ({ ...c, [ck]: !shut }))
            return (
              <GroupRows key={ck}>
                {i > 0 && <tr className="gap"><td colSpan={cols.length} /></tr>}
                <tr className={`grow t-${g.color}${shut ? ' closed' : ''}`} onClick={flip}>
                  <td colSpan={cols.length}>
                    <div className="band" role="button" tabIndex={0} aria-expanded={!shut} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); flip() } }}>
                      <span className="caret"><svg viewBox="0 0 24 24" width="12" height="12" fill="currentColor" aria-hidden><path d="M5 8h14l-7 8z" /></svg></span>
                      <span className="gico"><StatusIcon statusKey={group === 'acct' ? 'account' : g.key} /></span>
                      <span className="gname">{g.label}</span>
                      <span className="gcnt">{g.projects.length}</span>
                    </div>
                  </td>
                </tr>
                {!shut && (
                  <tr className="colh">
                    {cols.map(([k, text]) => (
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
                  g.projects.map((p) => (
                    <tr
                      key={p.id}
                      className="item"
                      onClick={(e) => {
                        // the whole row opens the project; links inside it keep their own destination
                        if (!(e.target as HTMLElement).closest('a')) router.push(`/team/projects/${p.id}`)
                      }}
                    >
                      {cols.map(([k]) => cell(k, p))}
                    </tr>
                  ))}
              </GroupRows>
            )
          })}
        </tbody>
      </table>
    </>
  )
}

function GroupRows({ children }: { children: ReactNode }) {
  return <>{children}</>
}

function initialGroup(adsRole: boolean): GroupKind {
  return adsRole ? 'is' : 'cs'
}
