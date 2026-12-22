'use client'

import { useState } from 'react'
import { getFileUrl } from '@/app/team/(workspace)/conversation-actions'
import { formatBytes } from '@/lib/files'

// A file name that downloads on click. The click asks the server for a short-lived link, which
// only works for people who may see the file, and then starts the download.
export function PPFileLink({ fileId, name, size, variant }: { fileId: string; name: string; size: number; variant: 'row' | 'chip' }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function open() {
    setBusy(true)
    setError(null)
    const res = await getFileUrl({ fileId })
    setBusy(false)
    if (!res.ok) {
      setError(res.error)
      return
    }
    window.location.assign(res.url)
  }

  if (variant === 'chip') {
    return (
      <span className="pp-chipf">
        <button type="button" onClick={open} disabled={busy} title="Download">
          {name}
          <span>{formatBytes(size)}</span>
        </button>
        {error && <span className="pp-err">{error}</span>}
      </span>
    )
  }
  return (
    <>
      <button type="button" className="pp-filelink" onClick={open} disabled={busy} title="Download">
        {name}
      </button>
      <span className="pp-sz">{formatBytes(size)}</span>
      {error && <span className="pp-err">{error}</span>}
    </>
  )
}
