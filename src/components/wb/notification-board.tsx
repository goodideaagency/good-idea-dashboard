'use client'

import { Fragment, useEffect, useRef, useState, useTransition } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { boldParts, inTab, notifGroups, notifTime, TYPE_LABEL, type NotifRow, type TeamNotifType } from '@/lib/team-notification-feed'
import { markAllTeamNotificationsRead, setTeamNotificationRead } from '@/app/team/(workspace)/notifications/actions'
import { PageFrame } from '@/components/page-frame'
import { Avatar } from '../team-ui'
import './board.css'
import './board.generated.css'

// The Notifications page list, built to its approved mockup. Class names are the mockup's own.

const stroke = { fill: 'none', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' } as const
const icon = (color: string, children: React.ReactNode) => (
  <svg viewBox="0 0 24 24" width="18" height="18" stroke={color} {...stroke} aria-hidden>{children}</svg>
)

// Things nobody did get a tinted icon; things somebody did get that person's picture.
const SYS = {
  due: { bg: '#fdf3dc', icon: icon('#8a5a00', <><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3 2" /></>) },
  active: { bg: '#e2f6f1', icon: icon('#0f7a63', <><rect x="4.5" y="5.5" width="15" height="14" rx="2" /><path d="M4.5 10h15M9 3.5v4M15 3.5v4" /></>) },
  ready: { bg: '#eaf6e6', icon: icon('#2f7a22', <><circle cx="12" cy="12" r="8.5" /><path d="M8.5 12.5l2.5 2.5 4.5-5" /></>) },
  audit: { bg: '#eaf2fe', icon: icon('#1d5fc4', <><rect x="5" y="4" width="14" height="16" rx="2" /><path d="M9 9.5l1.5 1.5L13.5 8M9 15h6" /></>) },
}

function Lead({ row }: { row: NotifRow }) {
  const system = row.type === 'due' || row.type === 'active' || row.type === 'ready' || row.type === 'audit'
  if (!system && row.actor) return <Avatar name={row.actor} size={36} />
  const s = SYS[row.type as keyof typeof SYS] ?? SYS.audit
  return <span className="sysi" style={{ background: s.bg }}>{s.icon}</span>
}

export function NotificationBoard({ rows, now, types }: { rows: NotifRow[]; now: string; types: TeamNotifType[] }) {
  const router = useRouter()
  const params = useSearchParams()
  const [tab, setTab] = useState<'unread' | 'all'>(params.get('tab') === 'all' ? 'all' : 'unread')
  const [picked, setPicked] = useState<TeamNotifType[]>(() =>
    (params.get('ty') ?? '').split(',').filter((t): t is TeamNotifType => types.includes(t as TeamNotifType)))
  // What was just clicked, so the row changes at once while the database catches up.
  const [changed, setChanged] = useState<Record<string, boolean>>({})
  const [open, setOpen] = useState(false)
  const [closed, setClosed] = useState<Record<string, boolean>>({})
  const tools = useRef<HTMLDivElement>(null)
  const [, start] = useTransition()

  useEffect(() => {
    const p = new URLSearchParams()
    if (tab !== 'unread') p.set('tab', tab)
    if (picked.length) p.set('ty', picked.join(','))
    const q = p.toString()
    window.history.replaceState(null, '', q ? `?${q}` : window.location.pathname)
  }, [tab, picked])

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

  const all = rows.map((r) => (r.id in changed ? { ...r, read: changed[r.id] } : r))
  const unread = all.filter((r) => !r.read).length
  const at = new Date(now)
  const groups = notifGroups(all.filter((r) => inTab(r, tab) && (!picked.length || picked.includes(r.type))), at)

  const mark = (id: string, read: boolean) => {
    setChanged((c) => ({ ...c, [id]: read }))
    start(() => setTeamNotificationRead(id, read))
  }
  const openRow = (r: NotifRow) => {
    if (!r.read) mark(r.id, true)
    router.push(r.href)
  }
  const markAll = () => {
    setChanged(Object.fromEntries(all.map((r) => [r.id, true])))
    start(() => markAllTeamNotificationsRead())
  }

  return (
    <PageFrame
      title="Notifications"
      actions={
        <div className="wb wb-nt">
          <button type="button" className="btn-s" disabled={unread === 0} onClick={markAll}>Mark all read</button>
        </div>
      }
    >
    <div className="wb wb-work wb-nt">

      <div className="tabs">
        <div className="seg">
          {([['unread', 'Unread', unread], ['all', 'All', all.length]] as const).map(([k, text, n]) => (
            <button type="button" key={k} className={`tab${tab === k ? ' on' : ''}`} aria-pressed={tab === k} onClick={() => setTab(k)}>
              {text}<span className="c">{n}</span>
            </button>
          ))}
        </div>
        <span className="sp" />
        <div className="tools" ref={tools}>
          <div className="fwrap">
            <button type="button" className={`fbtn${open ? ' open' : ''}${picked.length ? ' act' : ''}`} aria-label="Filter" title="Filter" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
              <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" aria-hidden><path d="M4 7h10M18 7h2M4 17h2M10 17h10" /><circle cx="16" cy="7" r="2" /><circle cx="8" cy="17" r="2" /></svg>
            </button>
            <div className={`pop${open ? ' show' : ''}`}>
              <div className="grp">
                <div className="gl">Type</div>
                <div className="opts">
                  {types.map((t) => {
                    const on = picked.includes(t)
                    return (
                      <button type="button" key={t} className={`opt${on ? ' on' : ''}`} aria-pressed={on} onClick={() => setPicked((p) => (on ? p.filter((x) => x !== t) : [...p, t]))}>
                        {TYPE_LABEL[t]}
                      </button>
                    )
                  })}
                </div>
              </div>
              <button type="button" className="clr" onClick={() => setPicked([])}>Clear all</button>
            </div>
          </div>
        </div>
      </div>

      <table>
        <colgroup><col style={{ width: 32 }} /><col style={{ width: 56 }} /><col /><col style={{ width: 240 }} /></colgroup>
        <tbody>
          {groups.length === 0 &&
            (tab === 'unread' && !picked.length ? (
              <tr className="allread">
                <td colSpan={4}>
                  <div className="big">You are all caught up</div>
                  <div className="sm">New comments, assignments and due dates will show up here.</div>
                </td>
              </tr>
            ) : (
              <tr className="empty"><td colSpan={4}>Nothing matches this filter.</td></tr>
            ))}
          {groups.map((g, i) => {
            const shut = !!closed[g.key]
            const flip = () => setClosed((c) => ({ ...c, [g.key]: !shut }))
            return (
              <Fragment key={g.key}>
                {i > 0 && <tr className="gap"><td colSpan={4} /></tr>}
                <tr className={`grow t-gray${shut ? ' closed' : ''}`} onClick={flip}>
                  <td colSpan={4}>
                    <div className="band" role="button" tabIndex={0} aria-expanded={!shut} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); flip() } }}>
                      <span className="caret"><svg viewBox="0 0 24 24" width="12" height="12" fill="currentColor" aria-hidden><path d="M5 8h14l-7 8z" /></svg></span>
                      <span className="gname">{g.label}</span>
                      <span className="gcnt">{g.rows.length}</span>
                    </div>
                  </td>
                </tr>
                {!shut &&
                  g.rows.map((r) => (
                    <tr
                      key={r.id}
                      className={`item nrow ${r.read ? 'read' : 'unread'}`}
                      tabIndex={0}
                      onClick={() => openRow(r)}
                      onKeyDown={(e) => { if (e.key === 'Enter' && e.target === e.currentTarget) openRow(r) }}
                    >
                      <td className="dotc">{!r.read && <span className="ud" title="Unread" />}</td>
                      <td className="avc"><Lead row={r} /></td>
                      <td>
                        <div className="ntitle">
                          {boldParts(r.title, [r.actor, r.projectTitle]).map((p, n) => (p.bold ? <b key={n}>{p.text}</b> : <Fragment key={n}>{p.text}</Fragment>))}
                        </div>
                        {r.body && <div className="nsnip">{r.body}</div>}
                        <div className="nmeta">{r.meta}</div>
                      </td>
                      <td className="whenc">
                        <div className="wr">
                          <button type="button" className="ma" onClick={(e) => { e.stopPropagation(); mark(r.id, !r.read) }}>
                            {r.read ? 'Mark as unread' : 'Mark as read'}
                          </button>
                          <span className="when">{notifTime(r.createdAt, at)}</span>
                        </div>
                      </td>
                    </tr>
                  ))}
              </Fragment>
            )
          })}
        </tbody>
      </table>
    </div>
    </PageFrame>
  )
}
