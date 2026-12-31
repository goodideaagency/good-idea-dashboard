'use client'

import { useRef, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { removePhoto, savePhoto } from '@/lib/photo-actions'

const button = 'rounded border border-[#e7e2d3] bg-white px-4 py-2 font-sans! text-sm font-semibold normal-case! tracking-normal! text-gray-900 hover:bg-[#f6f1e4]'

// Cuts the picture square and shrinks it before it leaves the computer, which also drops the hidden
// details photos carry (such as where they were taken).
async function square(file: File): Promise<Blob> {
  const image = await createImageBitmap(file)
  const side = Math.min(image.width, image.height)
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 256
  const draw = canvas.getContext('2d')!
  draw.fillStyle = '#fff'
  draw.fillRect(0, 0, 256, 256)
  draw.drawImage(image, (image.width - side) / 2, (image.height - side) / 2, side, side, 0, 0, 256, 256)
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('no image'))), 'image/jpeg', 0.85))
}

export function PhotoUpload({ photo, initial }: { photo: string | null; initial: string }) {
  const router = useRouter()
  const input = useRef<HTMLInputElement>(null)
  const [error, setError] = useState('')
  const [busy, start] = useTransition()

  const done = (r: { ok: true } | { ok: false; error: string }) => {
    if (!r.ok) return setError(r.error)
    router.refresh()
  }
  const pick = (file: File | undefined) => {
    if (!file) return
    setError('')
    start(async () => {
      try {
        const data = new FormData()
        data.set('photo', new File([await square(file)], 'photo.jpg', { type: 'image/jpeg' }))
        done(await savePhoto(data))
      } catch {
        setError('That picture could not be used. Try a JPG or PNG.')
      }
    })
  }

  return (
    <div className="mt-2">
      <div className="flex items-center gap-4">
        {photo ? (
          // eslint-disable-next-line @next/next/no-img-element -- served by our own signed-in route
          <img src={photo} alt="Your profile photo" width={64} height={64} className="h-16 w-16 rounded-full object-cover" />
        ) : (
          <span className="flex h-16 w-16 items-center justify-center rounded-full bg-[#f7cf4a] text-lg font-semibold text-black">{initial}</span>
        )}
        <input ref={input} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={(e) => { pick(e.target.files?.[0]); e.target.value = '' }} />
        <button type="button" className={button} disabled={busy} onClick={() => input.current?.click()}>
          {photo ? 'Change photo' : 'Upload photo'}
        </button>
        {photo && (
          <button type="button" className={button} disabled={busy} onClick={() => start(async () => done(await removePhoto()))}>
            Remove
          </button>
        )}
      </div>
      {error && <p className="mt-2 text-sm text-red-700" role="alert">{error}</p>}
    </div>
  )
}
