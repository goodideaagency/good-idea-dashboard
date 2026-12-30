'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { saveRecurrence, stopRecurrence } from '@/app/team/(workspace)/work-actions'
import { firstScheduledOnOrAfter, nextScheduledAfter, type Repeat } from '@/lib/work-schedule'
import type { RecurrenceInfo, WorkTarget } from '@/lib/team-data'
import { CHEV } from './icons'
import { ordinal, shortRepeat, WEEKDAY_NAMES } from './format'

const DAY = 86_400_000
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const MON3 = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

type Unit = 'days' | 'weeks' | 'months'
type Draft = { unit: Unit; n: number; day: number } // day: weekday 1..5 for weeks, day of month 1..28 (0 = the last day) for months

const UNITS: { value: Unit; label: string }[] = [
  { value: 'days', label: 'Days' },
  { value: 'weeks', label: 'Weeks' },
  { value: 'months', label: 'Months' },
]

const parse = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number)
  return Date.UTC(y, m - 1, d)
}
const iso = (t: number) => new Date(t).toISOString().slice(0, 10)
const md = (t: number) => `${MON3[new Date(t).getUTCMonth()]} ${new Date(t).getUTCDate()}`

function draftFrom(repeat: RecurrenceInfo | null, base: string): Draft {
  const b = new Date(parse(base))
  if (repeat?.active) {
    const a = new Date(parse(repeat.anchor_date))
    const wd = a.getUTCDay() >= 1 && a.getUTCDay() <= 5 ? a.getUTCDay() : 1
    if (repeat.cadence_kind === 'weekly') return { unit: 'weeks', n: 1, day: wd }
    if (repeat.cadence_kind === 'every_n_days') {
      const n = repeat.interval_days ?? 1
      return n % 7 === 0 ? { unit: 'weeks', n: n / 7, day: wd } : { unit: 'days', n, day: 0 }
    }
    const d = a.getUTCDate()
    return { unit: 'months', n: 1, day: d >= 29 ? 0 : d }
  }
  const dom = b.getUTCDate()
  return { unit: 'months', n: 1, day: dom > 28 ? 0 : dom }
}

// Turns the picture on screen into the schedule rule the database understands.
function ruleFrom(d: Draft, base: string): Repeat {
  const baseT = parse(base)
  const b = new Date(baseT)
  if (d.unit === 'days') return { kind: 'every_n_days', interval: d.n, anchor: base }
  if (d.unit === 'weeks') {
    let t = baseT
    while (new Date(t).getUTCDay() !== d.day) t += DAY
    return d.n === 1 ? { kind: 'weekly', interval: null, anchor: iso(t) } : { kind: 'every_n_days', interval: 7 * d.n, anchor: iso(t) }
  }
  if (d.day === 0) {
    // "the last day": an anchor on the 31st, so shorter months use their last day.
    const y = b.getUTCMonth() === 0 && b.getUTCDate() < 31 ? b.getUTCFullYear() - 1 : b.getUTCFullYear()
    return { kind: 'monthly', interval: null, anchor: `${y}-01-31` }
  }
  return { kind: 'monthly', interval: null, anchor: iso(Date.UTC(b.getUTCFullYear(), b.getUTCMonth(), d.day)) }
}

function sentence(d: Draft): string {
  const wk = WEEKDAY_NAMES[d.day]
  if (d.unit === 'days') return d.n === 1 ? 'every day' : `every ${d.n} days`
  if (d.unit === 'weeks') return d.n === 1 ? `every ${wk}` : `every ${d.n} weeks on ${wk}`
  return `on ${d.day === 0 ? 'the last day' : 'the ' + ordinal(d.day)} of every month`
}

const REPEAT_ICON = (
  <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M17 2l4 4-4 4" />
    <path d="M3 11v-1a4 4 0 0 1 4-4h14" />
    <path d="M7 22l-4-4 4-4" />
    <path d="M21 13v1a4 4 0 0 1-4 4H3" />
  </svg>
)
const TICK_ICON = (
  <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M5 12.5l4.5 4.5L19 7" />
  </svg>
)

function Dropdown({ label, options, value, onPick }: { label: string; options: { value: string | number; label: string }[]; value: string | number; onPick: (v: string) => void }) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const h = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', h)
    return () => document.removeEventListener('mousedown', h)
  }, [open])
  return (
    <div ref={ref} className={`pp-dd${open ? ' pp-open' : ''}`}>
      <button type="button" className="pp-ddb" onClick={() => setOpen((o) => !o)}>
        <span>{label}</span>
        {CHEV}
      </button>
      <div className="pp-ddm">
        {options.map((o) => (
          <button
            key={o.value}
            type="button"
            className="pp-o"
            onClick={() => {
              onPick(String(o.value))
              setOpen(false)
            }}
          >
            <span>{o.label}</span>
            {String(o.value) === String(value) ? TICK_ICON : null}
          </button>
        ))}
      </div>
    </div>
  )
}

// "Monthly · 21st" next to the due date. Account managers and admins click it to open the repeat
// settings: how often on the left, a calendar of the dates it will land on at the right.
export function RepeatPopover({
  target,
  repeat,
  dueDate,
  today,
  canChange,
  returnProject,
}: {
  target: WorkTarget
  repeat: RecurrenceInfo | null
  dueDate: string | null
  today: string
  canChange: boolean
  returnProject?: string
}) {
  const active = repeat?.active ? repeat : null
  const base = dueDate ?? today
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState<Draft>(() => draftFrom(active, base))
  const [cal, setCal] = useState(() => {
    const d = new Date(parse(base))
    return { y: d.getUTCFullYear(), m: d.getUTCMonth() }
  })
  const rootRef = useRef<HTMLSpanElement>(null)

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  const rule = useMemo(() => ruleFrom(draft, base), [draft, base])
  const label = shortRepeat(active)

  const grid = useMemo(() => {
    const first = Date.UTC(cal.y, cal.m, 1)
    const start = first - new Date(first).getUTCDay() * DAY
    const end = start + 42 * DAY
    const set = new Set<number>()
    let c = parse(firstScheduledOnOrAfter(rule, base))
    for (let i = 0; i < 400 && c < end; i++) {
      set.add(c)
      c = parse(nextScheduledAfter(rule, iso(c)))
    }
    const cells = []
    for (let i = 0; i < 42; i++) {
      const t = start + i * DAY
      const d = new Date(t)
      const out = d.getUTCMonth() !== cal.m
      const tToday = parse(today)
      const cls = out ? ' pp-out' : t < tToday ? ' pp-past' : ''
      const mark = t === tToday ? ' pp-today' : t === parse(base) ? ' pp-next' : set.has(t) ? ' pp-sched' : ''
      cells.push({ t, day: d.getUTCDate(), cls: `pp-dn${cls}${mark}` })
    }
    return cells
  }, [cal, rule, base, today])

  const hidden =
    'projectId' in target ? (
      <input type="hidden" name="project_id" value={target.projectId} />
    ) : (
      <input type="hidden" name="task_id" value={target.taskId} />
    )

  if (!canChange) {
    return active ? (
      <span className="pp-recro">
        {REPEAT_ICON}
        {label}
      </span>
    ) : (
      <span className="pp-mu">Does not repeat</span>
    )
  }

  const setUnit = (u: Unit) => {
    if (u === draft.unit) return
    const dom = new Date(parse(base)).getUTCDate()
    const wd = new Date(parse(base)).getUTCDay()
    setDraft({ unit: u, n: u === 'months' ? 1 : draft.n, day: u === 'weeks' ? (wd >= 1 && wd <= 5 ? wd : 1) : u === 'months' ? (dom > 28 ? 0 : dom) : 0 })
  }
  const dayOptions = [...Array.from({ length: 28 }, (_, i) => ({ value: i + 1, label: `the ${ordinal(i + 1)}` })), { value: 0, label: 'the last day' }]
  const weekdayOptions = [1, 2, 3, 4, 5].map((i) => ({ value: i, label: WEEKDAY_NAMES[i] }))
  const unitLabel = draft.n === 1 ? draft.unit.slice(0, -1) : draft.unit

  return (
    <span ref={rootRef} style={{ display: 'contents' }}>
      <button
        type="button"
        className="pp-rec"
        onClick={() => {
          setDraft(draftFrom(active, base))
          const d = new Date(parse(base))
          setCal({ y: d.getUTCFullYear(), m: d.getUTCMonth() })
          setOpen((o) => !o)
        }}
        aria-expanded={open}
      >
        {active ? REPEAT_ICON : null}
        {label}
      </button>

      <div className={`pp-pop pp-rp${open ? ' pp-show' : ''}`}>
        <form action={saveRecurrence} onSubmit={() => setTimeout(() => setOpen(false), 0)}>
          {hidden}
          {returnProject && <input type="hidden" name="return_project" value={returnProject} />}
          <input type="hidden" name="kind" value={rule.kind} />
          <input type="hidden" name="interval" value={rule.interval ?? ''} />
          <input type="hidden" name="anchor" value={rule.anchor} />

          <div className="pp-rpmain">
            <div className="pp-rpl">
              <p className="pp-rpt">Repeat this work</p>
              <div className="pp-fr2">
                <span className="pp-k2">Every</span>
                <input
                  className="pp-num"
                  type="text"
                  inputMode="numeric"
                  maxLength={3}
                  aria-label="Every how many"
                  value={draft.unit === 'months' ? '1' : String(draft.n)}
                  disabled={draft.unit === 'months'}
                  title={draft.unit === 'months' ? 'Monthly work repeats every month' : undefined}
                  onChange={(e) => {
                    const n = parseInt(e.target.value.replace(/\D/g, ''), 10)
                    const max = draft.unit === 'days' ? 365 : 52
                    setDraft({ ...draft, n: Number.isNaN(n) ? 1 : Math.max(1, Math.min(max, n)) })
                  }}
                />
                <Dropdown label={unitLabel} options={UNITS} value={draft.unit} onPick={(v) => setUnit(v as Unit)} />
              </div>
              {draft.unit === 'days' && (
                <div className="pp-fr2">
                  <span className="pp-k2">Start</span>
                  <span className="pp-st">from the current due date, {md(parse(base))}</span>
                </div>
              )}
              {draft.unit === 'weeks' && (
                <div className="pp-fr2">
                  <span className="pp-k2">On</span>
                  <Dropdown label={WEEKDAY_NAMES[draft.day]} options={weekdayOptions} value={draft.day} onPick={(v) => setDraft({ ...draft, day: Number(v) })} />
                </div>
              )}
              {draft.unit === 'months' && (
                <div className="pp-fr2">
                  <span className="pp-k2">On</span>
                  <Dropdown label={draft.day === 0 ? 'the last day' : `the ${ordinal(draft.day)}`} options={dayOptions} value={draft.day} onPick={(v) => setDraft({ ...draft, day: Number(v) })} />
                </div>
              )}
              {draft.unit === 'weeks' && <p className="pp-rnote">Weekly work lands on a weekday.</p>}
            </div>

            <div className="pp-rpr">
              <div className="pp-calh">
                <b>
                  {MONTHS[cal.m]} {cal.y}
                </b>
                <span className="pp-nv">
                  <button
                    type="button"
                    onClick={() => {
                      const d = new Date(parse(today))
                      setCal({ y: d.getUTCFullYear(), m: d.getUTCMonth() })
                    }}
                  >
                    Today
                  </button>
                  <button type="button" aria-label="Previous month" onClick={() => setCal((c) => (c.m === 0 ? { y: c.y - 1, m: 11 } : { y: c.y, m: c.m - 1 }))}>
                    <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" style={{ transform: 'rotate(180deg)' }}>
                      <path d="M6 9l6 6 6-6" />
                    </svg>
                  </button>
                  <button type="button" aria-label="Next month" onClick={() => setCal((c) => (c.m === 11 ? { y: c.y + 1, m: 0 } : { y: c.y, m: c.m + 1 }))}>
                    <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M6 9l6 6 6-6" />
                    </svg>
                  </button>
                </span>
              </div>
              <div className="pp-calg">
                {['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'].map((x) => (
                  <div key={x} className="pp-dow">
                    {x}
                  </div>
                ))}
                {grid.map((c) => (
                  <div key={c.t} className={c.cls}>
                    <span>{c.day}</span>
                  </div>
                ))}
              </div>
              <div className="pp-legend">
                <span>
                  <i style={{ background: '#1a1a1a' }} />
                  Due now ({md(parse(base))})
                </span>
                <span>
                  <i style={{ boxShadow: 'inset 0 0 0 1.5px #1a1a1a' }} />
                  Scheduled
                </span>
              </div>
            </div>
          </div>

          <div className="pp-sum">
            Repeats <b>{sentence(draft)}</b>. The next date stays put even if a round is finished late.
          </div>
          <div className="pp-foot">
            {active && (
              <button type="submit" formAction={stopRecurrence} className="pp-stop">
                Stop repeating
              </button>
            )}
            <span className="pp-bar">
              <button type="button" className="pp-btn-s" onClick={() => setOpen(false)}>
                Cancel
              </button>
              <button type="submit" className="pp-btn-y">
                Save
              </button>
            </span>
          </div>
        </form>
      </div>
    </span>
  )
}
