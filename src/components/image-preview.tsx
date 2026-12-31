'use client'

import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'

// An image attachment shown as a picture. Clicking opens a larger view on top of the page: it never
// downloads and never opens a new window. Closes with the X, a click on the backdrop, or Esc.

// The site sets every button in uppercase mono; a file name must read as it was written.
const PLAIN = { textTransform: 'none', letterSpacing: 0, fontFamily: 'inherit' } as const

export type PreviewLook = 'thread' | 'tile' | 'row' | 'file'

export function ImagePreview({ src, name, sizeLabel, look, detail }: { src: string; name: string; sizeLabel: string; look: PreviewLook; detail?: string }) {
  const [open, setOpen] = useState(false)

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [open])

  const image = (className: string) => (
    // A short-lived private link, so next/image does not apply.
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt={name} loading="lazy" className={className} />
  )

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        title="View larger"
        style={PLAIN}
        className={
          look === 'file'
            ? 'flex w-full min-w-0 cursor-zoom-in items-center gap-3 text-left text-sm font-medium text-gray-900 hover:underline'
            : look === 'row'
            ? 'inline-flex cursor-zoom-in items-center gap-2.5 align-middle text-left font-medium text-gray-900 hover:underline'
            : look === 'tile'
              ? 'group flex cursor-zoom-in flex-col items-center gap-1.5'
              : 'block cursor-zoom-in text-left'
        }
      >
        {look === 'file' && (
          <>
            {image('h-10 w-10 flex-none rounded-md border border-[#e7e2d3] bg-white object-cover')}
            <span className="grid min-w-0">
              <span className="truncate">{name}</span>
              {detail && <span className="truncate text-xs font-normal text-gray-400">{detail}</span>}
            </span>
          </>
        )}
        {look === 'row' && (
          <>
            {image('h-6 w-8 flex-none rounded-[3px] border border-[#e7e2d3] bg-white object-cover')}
            {name}
          </>
        )}
        {look === 'tile' && (
          <>
            {image('h-20 w-20 bg-white object-cover ring-1 ring-[#ece7d8] group-hover:ring-gray-400')}
            <span className="w-20 truncate text-center text-xs text-gray-600 group-hover:text-gray-900">{name}</span>
          </>
        )}
        {look === 'thread' && (
          <>
            {image('block h-[140px] w-[224px] max-w-full rounded border border-[#e7e2d3] bg-white object-cover hover:border-[#bdb59f]')}
            <span className="mt-1 block max-w-[224px] truncate text-xs text-gray-400">
              {name} · {sizeLabel}
            </span>
          </>
        )}
      </button>

      {open &&
        createPortal(
          <div
            role="dialog"
            data-lightbox
            aria-modal="true"
            aria-label={name}
            onClick={() => setOpen(false)}
            className="fixed inset-0 z-[100] flex flex-col bg-[#1a1a1a]/85"
          >
            <div className="flex flex-none items-center justify-between py-3.5 pl-7 pr-5 text-white" onClick={(e) => e.stopPropagation()}>
              <span className="min-w-0 truncate text-sm">
                <span className="font-medium">{name}</span>
                <span className="ml-2.5 text-[13px] text-[#b9b4a4]">{sizeLabel}</span>
              </span>
              <button
                type="button"
                autoFocus
                onClick={() => setOpen(false)}
                aria-label="Close"
                title="Close (Esc)"
                className="h-9 w-9 flex-none cursor-pointer rounded text-[28px] leading-none hover:bg-white/15"
              >
                ×
              </button>
            </div>
            <div className="flex min-h-0 flex-1 items-center justify-center px-12 pb-12">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={src} alt={name} onClick={(e) => e.stopPropagation()} className="max-h-full max-w-full rounded bg-white" />
            </div>
          </div>,
          document.body
        )}
    </>
  )
}
