'use client'

import { useState } from 'react'
import { getFileUrl } from '@/app/team/(workspace)/conversation-actions'
import { formatBytes } from '@/lib/files'

// A file chip. Clicking asks the server for a 60-second download link (which only works for people
// who may see the file) and then starts the download.
export function FileLink({ fileId, name, size }: { fileId: string; name: string; size: number }) {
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

  return (
    <span className="inline-flex flex-col">
      <button
        type="button"
        onClick={open}
        disabled={busy}
        className="inline-flex max-w-full items-center gap-2 border border-[#e7e2d3] bg-white px-2.5 py-1 text-left text-xs text-gray-800 hover:bg-[#f6f1e4] disabled:opacity-60"
        title="Download"
      >
        <span aria-hidden>📎</span>
        <span className="truncate">{name}</span>
        <span className="shrink-0 text-gray-500">{formatBytes(size)}</span>
      </button>
      {error && <span className="mt-1 text-xs text-red-700">{error}</span>}
    </span>
  )
}
