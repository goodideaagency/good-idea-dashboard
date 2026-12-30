'use client'

import { useEffect, useRef, useState, type ReactNode } from 'react'
import Link from 'next/link'
import { Avatar } from '../team-ui'
import { ROLE_LABEL } from '@/lib/role-label'
import type { Person } from '@/lib/team-agency'

// The Agency page's header, as in the mockup: it stays at the top and shrinks as you scroll.

const stroke = { fill: 'none', stroke: 'currentColor', strokeLinecap: 'round', strokeLinejoin: 'round' } as const

export function AgencyShell({
  agency, account, accountCount, accountManager, choices, adsManagers, canAssign, showAds, viewAsUserId, setManager, viewAs, children,
}: {
  agency: { id: string; name: string }
  account: string | null
  accountCount: number
  accountManager: Person | null
  choices: Person[]
  adsManagers: Person[]
  canAssign: boolean
  showAds: boolean
  viewAsUserId: string | null
  setManager: (formData: FormData) => void | Promise<void>
  viewAs: (formData: FormData) => void | Promise<void>
  children: ReactNode
}) {
  const root = useRef<HTMLDivElement>(null)
  const sel = useRef<HTMLSpanElement>(null)
  const [open, setOpen] = useState(false)

  useEffect(() => {
    const onScroll = () => root.current?.style.setProperty('--p', Math.min(1, Math.max(0, window.scrollY / 44)).toFixed(3))
    const html = document.documentElement
    const before = html.style.overflowAnchor
    html.style.overflowAnchor = 'none' // the shrinking header must not make the page jump
    onScroll()
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      window.removeEventListener('scroll', onScroll)
      html.style.overflowAnchor = before
    }
  }, [])

  useEffect(() => {
    if (!open) return
    const away = (e: MouseEvent) => {
      if (!sel.current?.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', away)
    return () => document.removeEventListener('mousedown', away)
  }, [open])

  const base = `/team/agencies/${agency.id}`
  return (
    <div ref={root} className="wb wb-ag" style={{ ['--p' as string]: 0 }}>
      <header className="head">
        <div className="head-in">
          <div>
            <nav className="crumbs" aria-label="Where you are">
              <Link href="/team/agencies">Agencies</Link>
              <span className="sep">/</span>
              {account ? (
                <>
                  <Link href={base}>{agency.name}</Link>
                  <span className="sep">/</span>
                  <span className="cur">{account}</span>
                </>
              ) : (
                <span className="cur">{agency.name}</span>
              )}
            </nav>
            <h1>
              {agency.name}
              {account && (<><span className="sl">/</span>{account}</>)}
            </h1>
          </div>
          <div className="meta">
            <div className="fld">
              <div className="k">Account manager</div>
              <div className="v">
                <span ref={sel} className={`ssel${canAssign ? '' : ' locked'}`}>
                  <span
                    className="ssel"
                    role={canAssign ? 'button' : undefined}
                    tabIndex={canAssign ? 0 : undefined}
                    aria-expanded={canAssign ? open : undefined}
                    onClick={() => canAssign && setOpen((o) => !o)}
                    onKeyDown={(e) => { if (canAssign && e.key === 'Enter') setOpen((o) => !o) }}
                  >
                    {accountManager && <Avatar name={accountManager.name} size={28} />}
                    <span className="nm">{accountManager?.name ?? 'Not set'}</span>
                    {canAssign ? (
                      <svg viewBox="0 0 24 24" width="12" height="12" strokeWidth="2.5" {...stroke} aria-hidden><path d="M6 9l6 6 6-6" /></svg>
                    ) : (
                      <svg viewBox="0 0 24 24" width="13" height="13" strokeWidth="2" {...stroke} aria-label="Only admins can change this"><rect x="5" y="11" width="14" height="9" rx="1" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></svg>
                    )}
                  </span>
                  {canAssign && (
                    <div className={`smenu${open ? ' show' : ''}`}>
                      {choices.map((c) => (
                        <form key={c.id} action={setManager} onSubmit={() => setOpen(false)}>
                          <input type="hidden" name="agency_id" value={agency.id} />
                          <input type="hidden" name="staff_id" value={c.id} />
                          <button type="submit" className="o po" style={{ width: '100%', border: 0, background: 'none', textAlign: 'left' }}>
                            <Avatar name={c.name} size={24} />
                            <span><span className="pn">{c.name}</span><span className="prl">{ROLE_LABEL[c.role]}</span></span>
                          </button>
                        </form>
                      ))}
                    </div>
                  )}
                </span>
              </div>
            </div>
            {showAds && (
              <div className="fld">
                <div className="k">Ads managers</div>
                <div className="v">
                  <span className="stack">{adsManagers.map((p) => <span key={p.id} className="av"><Avatar name={p.name} size={28} /></span>)}</span>
                  <span>{adsManagers.length}</span>
                  {canAssign && <span className="nolink" title="The Team page is not built yet">Manage</span>}
                </div>
              </div>
            )}
            <div className="fld">
              <div className="k">Accounts</div>
              <div className="v">{accountCount}</div>
            </div>
            {viewAsUserId && (
              <div className="fld">
                <div className="k">&nbsp;</div>
                <div className="v">
                  <form action={viewAs}>
                    <input type="hidden" name="user_id" value={viewAsUserId} />
                    <button type="submit" className="btn-o">View as agency</button>
                  </form>
                </div>
              </div>
            )}
          </div>
        </div>
      </header>
      <div className="page">{children}</div>
    </div>
  )
}
