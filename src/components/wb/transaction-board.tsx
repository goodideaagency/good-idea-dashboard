'use client'

// Admin -> Transactions, from the approved Transactions mockup.

import { useRouter } from 'next/navigation'
import { useEffect, useRef, useState, useTransition, type ReactNode } from 'react'
import type { Transactions } from '@/lib/team-transactions'
import {
  accountKey,
  BUSINESS_ZONE,
  filterRows,
  NO_FILTERS,
  pageOf,
  RANGES,
  SORTS,
  sortRows,
  STATUS_LABEL,
  type Filters,
  type Range,
  type Sort,
  type TxStatus,
  type TxType,
  type Window,
} from '@/lib/transaction-rows'
import './board.css'
import './board.generated.css'
import './transactions.css'

const SIZES = [25, 50, 100, 200]
const TYPES: TxType[] = ['Monthly', 'One-time', 'Credits']

const stroke = { fill: 'none', stroke: 'currentColor', strokeLinecap: 'round', strokeLinejoin: 'round' } as const
const Tick = () => (
  <svg viewBox="0 0 24 24" width="14" height="14" strokeWidth="2.5" {...stroke} aria-hidden>
    <path d="M5 12l5 5 9-10" />
  </svg>
)

const money = (cents: number, currency: string) => new Intl.NumberFormat('en-US', { style: 'currency', currency }).format(cents / 100)
// The year is shown only for payments from an earlier year.
function when(ms: number, today: string) {
  const year = new Intl.DateTimeFormat('en-US', { timeZone: BUSINESS_ZONE, year: 'numeric' }).format(ms)
  return new Intl.DateTimeFormat('en-US', { timeZone: BUSINESS_ZONE, month: 'short', day: 'numeric', ...(year !== today.slice(0, 4) && { year: 'numeric' }) }).format(ms)
}
const shortDay = (day: string) => new Date(`${day}T12:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric', year: 'numeric' })

type Option = { value: string; label: string; group?: string }

// One filter field. `multi` keeps the list open and shows checkboxes.
function Dropdown({ title, shown, options, selected, multi, open, onOpen, onPick }: { title: string; shown: string; options: Option[]; selected: string[]; multi?: boolean; open: boolean; onOpen: () => void; onPick: (value: string) => void }) {
  return (
    <div className="grp">
      <div className="gl">{title}</div>
      <div className={`dd${open ? ' open' : ''}`}>
        <button type="button" className="ddb" aria-expanded={open} aria-label={`${title}: ${shown}`} onClick={onOpen}>
          <span>{shown}</span>
          <svg viewBox="0 0 24 24" width="12" height="12" strokeWidth="2.5" {...stroke} aria-hidden>
            <path d="M6 9l6 6 6-6" />
          </svg>
        </button>
        {open && (
          <div className="ddm" role="listbox" aria-multiselectable={multi}>
            {options.map((o, i) => {
              const on = selected.includes(o.value)
              return (
                <div key={o.value}>
                  {o.group && o.group !== options[i - 1]?.group && <div className="gh">{o.group}</div>}
                  <button type="button" role="option" aria-selected={on} className={`o${on ? ' on' : ''}`} onClick={() => onPick(o.value)}>
                    {multi && (
                      <span className="box">
                        <Tick />
                      </span>
                    )}
                    <span>{o.label}</span>
                    {!multi && (
                      <span className="tk">
                        <Tick />
                      </span>
                    )}
                  </button>
                </div>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}

export function TransactionBoard({ data, window: range, today }: { data: Transactions | null; window: Window; today: string }) {
  const router = useRouter()
  const [loading, startLoading] = useTransition()
  const [f, setF] = useState<Filters>(NO_FILTERS)
  const [sort, setSort] = useState<Sort>('new')
  const [size, setSize] = useState(25)
  const [page, setPage] = useState(0)
  const [menu, setMenu] = useState<'filter' | 'sort' | null>(null)
  const [dd, setDd] = useState<string | null>(null)
  // "Custom" is chosen before any date is typed, so it is remembered here until then.
  const [custom, setCustom] = useState(range.range === 'custom')
  // Held here as well as in the address, so a second date typed while the first is loading is not lost.
  const [dates, setDates] = useState({ from: range.from, to: range.to })
  const tools = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!menu) return
    const down = (e: MouseEvent) => {
      if (tools.current?.contains(e.target as Node)) return
      setMenu(null)
      setDd(null)
    }
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      setMenu(null)
      setDd(null)
    }
    document.addEventListener('mousedown', down)
    document.addEventListener('keydown', key)
    return () => {
      document.removeEventListener('mousedown', down)
      document.removeEventListener('keydown', key)
    }
  }, [menu])

  const go = (next: Range, from = '', to = '') => {
    setPage(0)
    const query = new URLSearchParams({ range: next, ...(from && { from }), ...(to && { to }) })
    startLoading(() => router.replace(next === '30' ? '/team/transactions' : `/team/transactions?${query}`, { scroll: false }))
  }
  const pickDate = (end: 'from' | 'to', value: string) => {
    // A date being typed passes through years like 0002 on the way to 2026.
    if (value && value < '2000') return
    const next = { ...dates, [end]: value }
    setDates(next)
    go('custom', next.from, next.to)
  }
  const change = (next: Partial<Filters>) => {
    setPage(0)
    setF((old) => ({ ...old, ...next }))
  }
  const toggle = <T,>(list: T[], v: T) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v])

  const rows = data?.rows ?? []
  const list = sortRows(filterRows(rows, f), sort)
  const { at, pages, first, shown } = pageOf(list, page, size)

  const agencies = [...new Set([...(data?.agencies ?? []), ...rows.map((r) => r.agency)])].filter(Boolean).sort((a, b) => a.localeCompare(b))
  const accounts = [...new Map([...(data?.accounts ?? []), ...rows.map((r) => ({ agency: r.agency, name: r.account }))].filter((a) => a.name && (!f.agency || a.agency === f.agency)).map((a) => [accountKey(a.agency, a.name), a])).values()].sort((a, b) => a.name.localeCompare(b.name) || a.agency.localeCompare(b.agency))
  const accountLabel = (a: { agency: string; name: string }) => (accounts.filter((x) => x.name === a.name).length > 1 ? `${a.name} (${a.agency})` : a.name)
  const services: Option[] = TYPES.flatMap((type) =>
    [...new Set(rows.filter((r) => r.type === type).map((r) => r.service))].sort((a, b) => a.localeCompare(b)).map((s) => ({ value: s, label: s, group: type }))
  )
  // A service picked under another date range stays listed, so it can be unticked.
  for (const s of f.services) if (!services.some((o) => o.value === s)) services.push({ value: s, label: s })

  const current: Range = custom ? 'custom' : range.range
  const rangeLabel = RANGES.find(([r]) => r === current)![1]
  const dateChip = range.range === 'all' ? '' : range.range !== 'custom' ? RANGES.find(([r]) => r === range.range)![1] : range.from || range.to ? `${range.from ? shortDay(range.from) : 'Start'} to ${range.to ? shortDay(range.to) : 'today'}` : ''
  const summary = (all: string, picked: string[]) => (!picked.length ? all : picked.length === 1 ? picked[0] : `${picked.length} selected`)
  const changed = current !== '30' || !!(f.agency || f.account || f.services.length || f.statuses.length)

  const chips: [key: string, label: string, remove: () => void][] = []
  if (dateChip)
    chips.push(['range', dateChip, () => {
      setCustom(false)
      setDates({ from: '', to: '' })
      go('all')
    }])
  if (f.agency) chips.push(['agency', f.agency, () => change({ agency: '' })])
  if (f.account) chips.push(['account', f.account.split('\n')[1], () => change({ account: '' })])
  for (const s of f.services) chips.push([`service:${s}`, s, () => change({ services: f.services.filter((x) => x !== s) })])
  for (const s of f.statuses) chips.push([`status:${s}`, STATUS_LABEL[s][1], () => change({ statuses: f.statuses.filter((x) => x !== s) })])

  const field = (key: string) => ({ open: dd === key, onOpen: () => setDd(dd === key ? null : key) })
  // A click in the panel outside the open list closes that list.
  const panelDown = (e: { target: EventTarget }) => {
    if (dd && !(e.target as Element).closest('.dd')) setDd(null)
  }

  let body: ReactNode
  if (!data)
    body = (
      <tr className="empty">
        <td colSpan={7}>Transactions could not be loaded from Stripe. Refresh the page to try again.</td>
      </tr>
    )
  else if (!shown.length)
    body = (
      <tr className="empty">
        <td colSpan={7}>No transactions match these filters.</td>
      </tr>
    )
  else
    body = shown.map((r) => (
      <tr key={r.id} className={`item${r.url ? '' : ' flat'}`} onClick={() => r.url && window.open(r.url, '_blank', 'noopener,noreferrer')}>
        <td className="when">{when(r.date, today)}</td>
        <td title={r.service}>
          <span className="ttl">{r.service}</span>
        </td>
        <td title={r.agency}>{r.agency || <span className="dash">—</span>}</td>
        <td title={r.account}>{r.account || <span className="dash">—</span>}</td>
        <td className="r money">{money(r.amount, r.currency)}</td>
        <td>
          <span className={`pill l ${STATUS_LABEL[r.status][0]}`}>{STATUS_LABEL[r.status][1]}</span>
        </td>
        <td className="r">
          {r.url && (
            <a className="inv" href={r.url} target="_blank" rel="noopener noreferrer" title="View in Stripe" aria-label="View in Stripe" onClick={(e) => e.stopPropagation()}>
              <svg viewBox="0 0 24 24" width="16" height="16" strokeWidth="1.75" {...stroke} aria-hidden>
                <path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" />
              </svg>
            </a>
          )}
        </td>
      </tr>
    ))

  return (
    <div className="page">
      <h1>Transactions</h1>
      <div className="bar2">
        {chips.map(([key, label, remove]) => (
          <span key={key} className="chip">
            {label}
            <button type="button" aria-label={`Remove ${label}`} onClick={remove}>
              ×
            </button>
          </span>
        ))}
        <span className="sp" />
        <div className="tools" ref={tools}>
          <div className="fwrap">
            <button type="button" className={`fbtn${menu === 'filter' ? ' open' : ''}${changed ? ' act' : ''}`} aria-label="Filter" title="Filter" aria-expanded={menu === 'filter'} onClick={() => {
              setDd(null)
              setMenu(menu === 'filter' ? null : 'filter')
            }}>
              <svg viewBox="0 0 24 24" width="18" height="18" strokeWidth="1.75" {...stroke} aria-hidden>
                <path d="M4 7h10M18 7h2M4 17h2M10 17h10" />
                <circle cx="16" cy="7" r="2" />
                <circle cx="8" cy="17" r="2" />
              </svg>
            </button>
            <div className={`pop${menu === 'filter' ? ' show' : ''}`} onMouseDown={panelDown}>
              <Dropdown
                title="Date"
                shown={rangeLabel}
                options={RANGES.map(([value, label]) => ({ value, label }))}
                selected={[current]}
                {...field('date')}
                onPick={(v) => {
                  setDd(null)
                  setCustom(v === 'custom')
                  if (v !== 'custom') {
                    setDates({ from: '', to: '' })
                    go(v as Range)
                  }
                }}
              />
              {current === 'custom' && (
                <div className="two">
                  <input type="date" aria-label="From" defaultValue={dates.from} max={today} onChange={(e) => pickDate('from', e.target.value)} />
                  <input type="date" aria-label="To" defaultValue={dates.to} max={today} onChange={(e) => pickDate('to', e.target.value)} />
                </div>
              )}
              <Dropdown
                title="Agency"
                shown={f.agency || 'All agencies'}
                options={[{ value: '', label: 'All agencies' }, ...agencies.map((a) => ({ value: a, label: a }))]}
                selected={[f.agency]}
                {...field('agency')}
                onPick={(v) => {
                  setDd(null)
                  change({ agency: v, account: v && f.account && f.account.split('\n')[0] !== v ? '' : f.account })
                }}
              />
              <Dropdown
                title="Account"
                shown={f.account ? f.account.split('\n')[1] : 'All accounts'}
                options={[{ value: '', label: 'All accounts' }, ...accounts.map((a) => ({ value: accountKey(a.agency, a.name), label: accountLabel(a) }))]}
                selected={[f.account]}
                {...field('account')}
                onPick={(v) => {
                  setDd(null)
                  change({ account: v })
                }}
              />
              <Dropdown title="Service" shown={summary('All services', f.services)} options={services} selected={f.services} multi {...field('service')} onPick={(v) => change({ services: toggle(f.services, v) })} />
              <Dropdown
                title="Status"
                shown={summary('All statuses', f.statuses.map((s) => STATUS_LABEL[s][1]))}
                options={(Object.keys(STATUS_LABEL) as TxStatus[]).map((s) => ({ value: s, label: STATUS_LABEL[s][1] }))}
                selected={f.statuses}
                multi
                {...field('status')}
                onPick={(v) => change({ statuses: toggle(f.statuses, v as TxStatus) })}
              />
              <button type="button" className="clr" onClick={() => {
                setDd(null)
                setCustom(false)
                setDates({ from: '', to: '' })
                change(NO_FILTERS)
                if (range.range !== '30') go('30')
              }}>
                Clear all
              </button>
            </div>
          </div>
          <div className="gwrap">
            <button type="button" className={`fbtn${menu === 'sort' ? ' open' : ''}`} aria-label="Sort" title="Sort" aria-expanded={menu === 'sort'} onClick={() => {
              setDd(null)
              setMenu(menu === 'sort' ? null : 'sort')
            }}>
              <svg viewBox="0 0 24 24" width="18" height="18" strokeWidth="1.75" {...stroke} aria-hidden>
                <path d="M7 4v16M3.5 16.5L7 20l3.5-3.5M17 20V4M13.5 7.5L17 4l3.5 3.5" />
              </svg>
            </button>
            <div className={`gmenu${menu === 'sort' ? ' show' : ''}`}>
              <div className="gh">Sort by</div>
              {SORTS.map(([k, label]) => (
                <button type="button" key={k} className={`o${sort === k ? ' on' : ''}`} onClick={() => {
                  setSort(k)
                  setPage(0)
                  setMenu(null)
                }}>
                  <span>{label}</span>
                  <span className="ck2">
                    <Tick />
                  </span>
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      <table className={loading ? 'loading' : undefined} aria-busy={loading}>
        <colgroup>
          {[9, 23, 18, 22, 11, 12, 5].map((w, i) => (
            <col key={i} style={{ width: `${w}%` }} />
          ))}
        </colgroup>
        <thead>
          <tr>
            <th>Date</th>
            <th>Service</th>
            <th>Agency</th>
            <th>Account</th>
            <th className="r">Amount</th>
            <th>Status</th>
            <th />
          </tr>
        </thead>
        <tbody>{body}</tbody>
      </table>

      <div className="foot">
        <label>
          Rows
          <select value={size} onChange={(e) => {
            setSize(Number(e.target.value))
            setPage(0)
          }}>
            {SIZES.map((n) => (
              <option key={n}>{n}</option>
            ))}
          </select>
        </label>
        <span className="sp" />
        <span>{list.length ? `${first + 1}–${first + shown.length} of ${list.length}` : '0'}</span>
        <button type="button" className="pg" aria-label="Previous page" disabled={at === 0} onClick={() => setPage(at - 1)}>
          ‹
        </button>
        <button type="button" className="pg" aria-label="Next page" disabled={at >= pages - 1} onClick={() => setPage(at + 1)}>
          ›
        </button>
      </div>
    </div>
  )
}
