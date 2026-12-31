'use client'

import '../account-profile.css'
import './account-view.css'
import Link from 'next/link'
import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { getAccountFileUrl } from '@/app/dashboard/clients/file-actions'
import { ImagePreview } from '@/components/image-preview'
import { isPreviewImage, previewSrc } from '@/lib/preview'
import { formatBytes } from '@/lib/files'
import { PPPill } from './pill'

export type AccountViewData = {
  name: string
  website: string | null
  logoUrl: string | null
  initials: string
  files: { id: string; name: string; size: number; date: string }[]
  projects: { id: string; title: string; statusLabel: string; statusColor: string }[]
}

const svg = (size: number, children: React.ReactNode) => (
  <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    {children}
  </svg>
)

// A typed address becomes a link only if it is a web address; anything else stays plain text.
function webHref(raw: string): string | null {
  const url = /^https?:\/\//i.test(raw) ? raw : /^[\w-]+(\.[\w-]+)+(\/\S*)?$/.test(raw) ? `https://${raw}` : null
  return url
}

// Focus moves into the panel when it opens, without drawing a ring round the close button.
const focusPanel = (el: HTMLElement | null) => el?.focus()

export function AccountQuickView({ account }: { account: AccountViewData }) {
  const [open, setOpen] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      // Esc closes an open picture first; the panel stays until the next press.
      if (e.key === 'Escape' && !document.querySelector('[data-lightbox]')) setOpen(false)
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [open])

  async function download(id: string) {
    setError(null)
    const res = await getAccountFileUrl({ fileId: id })
    if (!res.ok) setError(res.error)
    else window.location.assign(res.url)
  }

  const href = account.website ? webHref(account.website.trim()) : null

  return (
    <>
      <button type="button" className="aq-eye" onClick={() => setOpen(true)} aria-label="View account profile" title="View account profile">
        {svg(17, (
          <>
            <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" />
            <circle cx="12" cy="12" r="2.8" />
          </>
        ))}
      </button>

      {open &&
        createPortal(
          <>
            <div className="aq-dim" onClick={() => setOpen(false)} />
            <aside className="aq-drawer" tabIndex={-1} ref={focusPanel} role="dialog" aria-modal="true" aria-label={`${account.name} profile`}>
              <div className="aq-head">
                {account.logoUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={account.logoUrl} alt="" className="aq-logo" />
                ) : (
                  <span className="aq-logo" aria-hidden>
                    {account.initials}
                  </span>
                )}
                <div className="aq-who">
                  <h2>{account.name}</h2>
                  {account.website &&
                    (href ? (
                      <a href={href} target="_blank" rel="noopener noreferrer">
                        {account.website}
                      </a>
                    ) : (
                      <span className="aq-meta">{account.website}</span>
                    ))}
                </div>
                <button type="button" className="aq-icon aq-close" onClick={() => setOpen(false)} aria-label="Close" title="Close (Esc)">
                  {svg(16, <path d="M6 6l12 12M18 6L6 18" />)}
                </button>
              </div>

              <div className="aq-body">
                <h3>Files</h3>
                {error && <p className="aq-err">{error}</p>}
                {account.files.length === 0 ? (
                  <p className="aq-empty">No files yet.</p>
                ) : (
                  <ul>
                    {account.files.map((f) => (
                      <li key={f.id}>
                        <span className="aq-file" title={f.name}>
                          {isPreviewImage(f.name) ? (
                            <ImagePreview src={previewSrc(f.id, 'account')} name={f.name} sizeLabel={formatBytes(f.size)} detail={`${f.date} · ${formatBytes(f.size)}`} look="file" />
                          ) : (
                            <>
                              <span className={`ap-ft ${f.name.split('.').pop()?.toLowerCase() ?? ''}`}>{(f.name.includes('.') ? f.name.split('.').pop()! : 'file').slice(0, 4)}</span>
                              <span className="aq-names">
                                <b>{f.name}</b>
                                <i>
                                  {f.date} · {formatBytes(f.size)}
                                </i>
                              </span>
                            </>
                          )}
                        </span>
                        <button type="button" className="aq-icon" onClick={() => download(f.id)} aria-label={`Download ${f.name}`} title="Download">
                          {svg(16, <path d="M12 4v11M7 10.5l5 5 5-5M5 20h14" />)}
                        </button>
                      </li>
                    ))}
                  </ul>
                )}

                <h3>Projects</h3>
                <ul>
                  {account.projects.map((p) => (
                    <li key={p.id}>
                      <Link href={`/team/projects/${p.id}`} onClick={() => setOpen(false)}>
                        {p.title}
                      </Link>
                      <PPPill color={p.statusColor} label={p.statusLabel} />
                    </li>
                  ))}
                </ul>
              </div>
            </aside>
          </>,
          document.body
        )}
    </>
  )
}
