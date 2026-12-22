'use client'

import { useEffect, useState, type CSSProperties, type ReactNode } from 'react'

// The page frame for one project: a header that stays at the top while you scroll and gets
// smaller (the page map and the small labels disappear), a working column on the left and the
// comment pane on the right, which runs the full height of the screen below the header.
export function ProjectShell({ header, left, right }: { header: ReactNode; left: ReactNode; right: ReactNode }) {
  const [compact, setCompact] = useState(false)

  useEffect(() => {
    function onScroll() {
      const y = window.scrollY
      // Shrinking the header shortens the page a little. Only do it when there is plenty of
      // scroll left, and leave it again only near the very top, so it can never flicker.
      const room = document.documentElement.scrollHeight - window.innerHeight
      setCompact((c) => (c ? y > 20 : y > 70 && room > 160))
    }
    onScroll()
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [])

  return (
    <div data-compact={compact} className="group/shell" style={{ '--hdr': compact ? '72px' : '136px' } as CSSProperties}>
      <div className="sticky top-0 z-30 -mx-4 border-b border-[#f0ece0] bg-white px-4 sm:-mx-6 sm:px-6 lg:-mx-10 lg:px-10">{header}</div>
      <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_380px]">
        <div className="min-w-0 py-6 lg:pr-10">{left}</div>
        <aside className="flex flex-col border-t border-[#f0ece0] py-6 lg:sticky lg:top-[var(--hdr)] lg:h-[calc(100vh-var(--hdr))] lg:border-l lg:border-t-0 lg:pl-6">
          {right}
        </aside>
      </div>
    </div>
  )
}

// A small link that opens a collapsed section and scrolls to it ("Checklist 6/10", "Files 4").
export function JumpChip({ target, children }: { target: string; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={() => {
        const el = document.getElementById(target)
        if (!el) return
        if (el instanceof HTMLDetailsElement) el.open = true
        el.scrollIntoView({ behavior: 'smooth', block: 'start' })
      }}
      className="inline-flex items-center gap-1.5 font-sans! text-sm normal-case! tracking-normal! text-gray-600 hover:text-gray-900"
    >
      {children}
    </button>
  )
}

// A scrolling list that starts at the bottom, where the newest comment is.
export function StickToBottom({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <div
      className={className}
      ref={(el) => {
        if (el) el.scrollTop = el.scrollHeight
      }}
    >
      {children}
    </div>
  )
}
