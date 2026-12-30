'use client'

import { useState } from 'react'
import { getFileUrl } from '@/app/team/(workspace)/conversation-actions'
import { getAccountFileUrl } from '@/app/dashboard/clients/file-actions'
import { FileTileVisual } from '@/components/file-tile'
import { ImagePreview } from '@/components/image-preview'
import { formatBytes } from '@/lib/files'
import { isPreviewImage, previewSrc, type FileSource } from '@/lib/preview'

// The agency side's file, looking like the live platform's: a square tile with the name under it.
// A picture opens larger; any other file downloads.
export function AttachmentTile({ fileId, name, size, source = 'project' }: { fileId: string; name: string; size: number; source?: FileSource }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  if (isPreviewImage(name)) {
    return <ImagePreview src={previewSrc(fileId, source)} name={name} sizeLabel={formatBytes(size)} look="tile" />
  }

  async function download() {
    setBusy(true)
    setError(null)
    const res = await (source === 'account' ? getAccountFileUrl({ fileId }) : getFileUrl({ fileId }))
    setBusy(false)
    if (!res.ok) setError(res.error)
    else window.location.assign(res.url)
  }

  return (
    <span className="inline-flex flex-col items-center">
      <button
        type="button"
        onClick={download}
        disabled={busy}
        title={name}
        style={{ textTransform: 'none', letterSpacing: 0, fontFamily: 'inherit' }}
        className="group flex cursor-pointer flex-col items-center gap-1.5 disabled:opacity-60"
      >
        <FileTileVisual title={name} extension={name.split('.').pop()} />
        <span className="w-20 truncate text-center text-xs text-gray-600 group-hover:text-gray-900">{name}</span>
      </button>
      {error && <span className="mt-1 w-20 text-center text-xs text-red-700">{error}</span>}
    </span>
  )
}
