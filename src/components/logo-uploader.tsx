'use client'

import { useRef, useState } from 'react'
import { useRouter } from 'next/navigation'

// Center-crops an image to a square client-side so we never have to store
// or reason about arbitrary aspect ratios -- takes the largest square that
// fits, centered on the image.
async function cropToSquare(file: File): Promise<Blob> {
  const objectUrl = URL.createObjectURL(file)
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image()
      image.onload = () => resolve(image)
      image.onerror = () => reject(new Error('Could not read image'))
      image.src = objectUrl
    })

    const size = Math.min(img.width, img.height)
    const canvas = document.createElement('canvas')
    canvas.width = size
    canvas.height = size
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('Canvas unsupported')
    ctx.drawImage(img, (img.width - size) / 2, (img.height - size) / 2, size, size, 0, 0, size, size)

    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('Crop failed'))), 'image/png', 0.92)
    })
  } finally {
    URL.revokeObjectURL(objectUrl)
  }
}

export function LogoUploader({
  accountId,
  currentUrl,
  initials,
}: {
  accountId: string
  currentUrl: string | null
  initials: string
}) {
  const router = useRouter()
  const [preview, setPreview] = useState(currentUrl)
  const [uploading, setUploading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  async function handleFile(file: File) {
    setError(null)
    setUploading(true)
    try {
      const cropped = await cropToSquare(file)
      const form = new FormData()
      form.append('account_id', accountId)
      form.append('file', cropped, 'logo.png')
      const res = await fetch('/api/uploads/logo', { method: 'POST', body: form })
      if (!res.ok) throw new Error('Upload failed')
      const data = await res.json()
      setPreview(data.url)
      router.refresh() // so the logo beside the title changes too
    } catch {
      setError('Could not upload that image. Try a different file.')
    } finally {
      setUploading(false)
    }
  }

  return (
    <div className="ap-logorow">
      {preview ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={preview} alt="" className="ap-logo" />
      ) : (
        <span className="ap-logo">{initials}</span>
      )}
      <div>
        <button type="button" className="ap-btn" onClick={() => inputRef.current?.click()} disabled={uploading}>
          {uploading ? 'Uploading…' : preview ? 'Change logo' : 'Upload logo'}
        </button>
        <input
          ref={inputRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0]
            e.target.value = ''
            if (file) handleFile(file)
          }}
        />
        <p>Automatically cropped to a square.</p>
        {error && <p className="ap-err">{error}</p>}
      </div>
    </div>
  )
}
