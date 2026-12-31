'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'

// Every account of an agency: the ones being managed first, then the rest.
export function AccountList({ agencyId, accounts }: { agencyId: string; accounts: { id: string; name: string; plans: string[] }[] }) {
  const router = useRouter()
  const [open, setOpen] = useState(true)
  const groups = [
    { title: 'Active plans', rows: accounts.filter((a) => a.plans.length > 0) },
    { title: 'No active plan', rows: accounts.filter((a) => a.plans.length === 0) },
  ].filter((g) => g.rows.length > 0)

  return (
    <section className={`sec${open ? '' : ' shut'}`}>
      <div className="sech" role="button" tabIndex={0} aria-expanded={open} onClick={() => setOpen((o) => !o)} onKeyDown={(e) => { if (e.key === 'Enter') setOpen((o) => !o) }}>
        <span className="lt">
          <span className="caret"><svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor" aria-hidden><path d="M5.5 8.5h13L12 16z" /></svg></span>
          Accounts
          <span className="cnt">{accounts.length}</span>
        </span>
      </div>
      <div className="secb">
        {groups.map((g) => (
          <div key={g.title} className="algroup">
            <div className="alhead">{g.title}<span>{g.rows.length}</span></div>
            {g.rows.map((a) => {
              const href = `/team/agencies/${agencyId}?account=${a.id}`
              return (
                <div key={a.id} className="alrow" onClick={(e) => { if (!(e.target as HTMLElement).closest('a')) router.push(href) }}>
                  <Link href={href}>{a.name}</Link>
                  <span>{a.plans.join(', ')}</span>
                </div>
              )
            })}
          </div>
        ))}
      </div>
    </section>
  )
}
