'use client'

// Agencies -> Archived, from the approved Archived mockup.

import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import { unarchive } from '@/app/team/(workspace)/archived/actions'
import { PageFrame } from '@/components/page-frame'
import './board.css'
import './board.generated.css'
import './archived.css'

export type ArchivedRow = { id: string; name: string; detail: string; href: string }

export function ArchivedBoard({ agencies, accounts }: { agencies: ArchivedRow[]; accounts: ArchivedRow[] }) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [tab, setTab] = useState<'agencies' | 'accounts'>('agencies')
  const [failed, setFailed] = useState(false)
  const ag = tab === 'agencies'
  const rows = ag ? agencies : accounts

  const restore = (id: string) => {
    setFailed(false)
    start(async () => {
      try {
        await unarchive(ag ? 'agency' : 'account', id)
      } catch {
        setFailed(true)
      }
    })
  }

  return (
    <PageFrame title="Archived">
    <div className="wb wb-work wb-ar">
      <div className="tabs">
        <div className="seg">
          {(
            [
              ['agencies', 'Agencies', agencies.length],
              ['accounts', 'Accounts', accounts.length],
            ] as const
          ).map(([key, label, count]) => (
            <button type="button" key={key} className={`tab${tab === key ? ' on' : ''}`} aria-pressed={tab === key} onClick={() => setTab(key)}>
              {label}
              <span className="c">{count}</span>
            </button>
          ))}
        </div>
      </div>
      {failed && (
        <p className="failed" role="alert">
          That did not save. Please try again.
        </p>
      )}
      <table>
        <colgroup>
          <col style={{ width: '40%' }} />
          <col style={{ width: '40%' }} />
          <col style={{ width: '20%' }} />
        </colgroup>
        <thead>
          <tr>
            <th>{ag ? 'Agency' : 'Account'}</th>
            <th>{ag ? 'Accounts' : 'Agency'}</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 && (
            <tr className="empty">
              <td colSpan={3}>No archived {tab}.</td>
            </tr>
          )}
          {rows.map((r) => (
            <tr key={r.id} className="item" onClick={() => router.push(r.href)}>
              <td title={r.name}>
                <span className="ttl">{r.name}</span>
              </td>
              <td>{r.detail}</td>
              <td className="r">
                <button
                  type="button"
                  className="un"
                  disabled={pending}
                  onClick={(e) => {
                    e.stopPropagation()
                    restore(r.id)
                  }}
                >
                  Unarchive
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
    </PageFrame>
  )
}
