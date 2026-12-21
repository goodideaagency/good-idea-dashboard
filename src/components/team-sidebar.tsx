'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useState } from 'react'
import { Logo } from './logo'

// The team workspace's side menu. Role-aware: what a person sees here matches the approved design
// (docs/projects/clickup-replacement/design). Pages that are not built yet show as "Soon" instead
// of linking to nowhere, so the menu already shows the finished shape.

function navCls(active: boolean) {
  return `flex items-center justify-between px-3 py-2 text-sm font-medium ${
    active ? 'bg-[#ece7d8] text-gray-900' : 'text-gray-700 hover:bg-[#f6f1e4]'
  }`
}

function Soon({ label, sub }: { label: string; sub?: boolean }) {
  return (
    <span
      className={`flex cursor-default items-center justify-between px-3 py-2 text-sm text-gray-400 ${sub ? 'pl-6' : 'font-medium'}`}
      title="Not built yet"
    >
      {label}
      <span className="font-mono text-[9px] uppercase tracking-wide">Soon</span>
    </span>
  )
}

const ADMIN_ITEMS: { label: string; href?: string }[] = [
  { label: 'Team' },
  { label: 'Templates', href: '/team/templates' },
  { label: 'Forms' },
  { label: 'Products' },
  { label: 'Transactions' },
  { label: 'Activity log' },
  { label: 'Archived' },
  { label: 'System' },
]

export function TeamSidebar({
  name,
  roleLabel,
  role,
  signout,
}: {
  name: string
  roleLabel: string
  role: 'admin' | 'account_manager' | 'ads_manager'
  signout: () => void | Promise<void>
}) {
  const pathname = usePathname()
  const initial = name.trim().charAt(0).toUpperCase() || '?'
  const [open, setOpen] = useState(false)
  const [adminOpen, setAdminOpen] = useState(pathname.startsWith('/team/templates'))

  // Close the drawer whenever navigation happens (mobile only), the React-recommended pattern.
  const [prevPathname, setPrevPathname] = useState(pathname)
  if (pathname !== prevPathname) {
    setPrevPathname(pathname)
    setOpen(false)
  }

  const nav = (
    <nav className="mt-6 space-y-1">
      <Link href="/team" className={navCls(pathname === '/team' || pathname.startsWith('/team/projects'))}>
        Work
      </Link>
      <Link href="/team/agencies" className={navCls(pathname.startsWith('/team/agencies'))}>
        Agencies
      </Link>
      {role !== 'ads_manager' && <Soon label="Audits" />}
      <Soon label="Notifications" />
      {role === 'admin' && (
        <div>
          <button
            type="button"
            onClick={() => setAdminOpen((o) => !o)}
            aria-expanded={adminOpen}
            style={{ fontFamily: 'inherit', textTransform: 'none', letterSpacing: 'normal', fontSize: '0.875rem' }}
            className={`${navCls(false)} w-full font-sans normal-case tracking-normal`}
          >
            Admin
            <svg viewBox="0 0 24 24" width="14" height="14" fill="none" aria-hidden className={adminOpen ? 'rotate-90' : ''}>
              <path d="M9 6l6 6-6 6" stroke="#6b7280" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
          {adminOpen && (
            <div className="mt-1 space-y-1">
              {ADMIN_ITEMS.map((it) =>
                it.href ? (
                  <Link key={it.label} href={it.href} className={`${navCls(pathname.startsWith(it.href))} pl-6`}>
                    {it.label}
                  </Link>
                ) : (
                  <Soon key={it.label} label={it.label} sub />
                )
              )}
            </div>
          )}
        </div>
      )}
    </nav>
  )

  const footer = (
    <div className="border-t border-[#ece7d8] pt-4">
      <div className="flex items-center gap-3">
        <span className="flex h-9 w-9 items-center justify-center bg-[#f7cf4a] font-mono text-sm font-semibold">
          {initial}
        </span>
        <div className="min-w-0">
          <p className="truncate text-sm font-medium text-gray-900">{name}</p>
          <p className="truncate font-mono text-[10px] uppercase tracking-wide text-gray-500">{roleLabel}</p>
        </div>
      </div>
      <form action={signout} className="mt-3">
        <button type="submit" className="text-xs text-gray-600 underline underline-offset-2 hover:text-gray-900">
          Sign out
        </button>
      </form>
    </div>
  )

  return (
    <>
      {/* Mobile top bar */}
      <div className="flex items-center justify-between border-b border-[#ece7d8] bg-[#f9f5f1] px-4 py-3 lg:hidden">
        <div className="flex items-center gap-2">
          <Logo height={20} />
          <span className="rounded-full border border-[#e7e2d3] px-2 py-0.5 font-mono text-[10px] uppercase tracking-wide text-gray-500">
            Team
          </span>
        </div>
        <button
          type="button"
          aria-label="Open menu"
          aria-expanded={open}
          onClick={() => setOpen((o) => !o)}
          className="px-2 py-1 text-sm text-gray-700"
        >
          Menu
        </button>
      </div>
      {open && (
        <div className="border-b border-[#ece7d8] bg-[#f9f5f1] px-4 pb-4 lg:hidden">
          {nav}
          <div className="mt-4">{footer}</div>
        </div>
      )}

      {/* Desktop sidebar */}
      <aside className="hidden w-64 shrink-0 flex-col justify-between border-r border-[#ece7d8] bg-[#f9f5f1] p-4 lg:flex lg:min-h-screen">
        <div>
          <div className="flex items-center gap-2 px-1 pt-2">
            <Logo height={22} />
            <span className="rounded-full border border-[#e7e2d3] px-2 py-0.5 font-mono text-[10px] uppercase tracking-wide text-gray-500">
              Team
            </span>
          </div>
          {nav}
        </div>
        {footer}
      </aside>
    </>
  )
}
