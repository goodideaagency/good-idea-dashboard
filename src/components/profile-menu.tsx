'use client'

import Link from 'next/link'
import { useEffect, useRef, useState } from 'react'

export type MenuSection = { heading: string; links: { href: string; label: string }[] }

// The icon and name at the bottom of a side menu; clicking it opens account links and Sign out.
// Used by both the agency side and the team workspace.
export function ProfileMenu({
  name,
  detail,
  sections,
  signout,
  photo,
}: {
  photo?: string | null
  name: string
  detail: string
  sections: MenuSection[]
  signout: () => void | Promise<void>
}) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const initial = name.trim().charAt(0).toUpperCase() || '?'

  useEffect(() => {
    if (!open) return
    function onClick(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', onClick)
    return () => document.removeEventListener('mousedown', onClick)
  }, [open])

  return (
    <div ref={ref} className="relative">
      {open && (
        <div className="absolute bottom-full left-0 mb-2 w-full border border-[#ece7d8] bg-white shadow-sm">
          {sections.map((section) => (
            <div key={section.heading}>
              <p className="px-3 pt-3 pb-1 text-xs font-mono uppercase tracking-wide text-gray-400">{section.heading}</p>
              {section.links.map((link) => (
                <Link
                  key={link.href}
                  href={link.href}
                  onClick={() => setOpen(false)}
                  className="block px-3 py-2 text-sm text-gray-700 hover:bg-[#f6f1e4]"
                >
                  {link.label}
                </Link>
              ))}
            </div>
          ))}
          <form action={signout}>
            <button className="block w-full border-t border-[#ece7d8] px-3 py-2 text-left font-sans! text-sm normal-case! tracking-normal! text-gray-700 hover:bg-[#f6f1e4]">
              Sign out
            </button>
          </form>
        </div>
      )}
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center gap-3 px-2 py-1 -mx-2 hover:bg-[#f6f1e4]"
      >
        {photo ? (
          // eslint-disable-next-line @next/next/no-img-element -- served by our own signed-in route
          <img src={photo} alt="" width={36} height={36} className="h-9 w-9 shrink-0 rounded-full object-cover" />
        ) : (
          <span className="flex h-9 w-9 shrink-0 items-center justify-center bg-[#f7cf4a] text-sm font-semibold text-black">
            {initial}
          </span>
        )}
        <div className="min-w-0 flex-1 text-left">
          <p className="truncate text-sm font-medium text-gray-900">{name}</p>
          <p className="truncate text-xs text-gray-500">{detail}</p>
        </div>
      </button>
    </div>
  )
}
