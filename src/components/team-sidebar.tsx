'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useState } from 'react'
import { Logo } from './logo'

function navCls(active: boolean) {
  return `block px-3 py-2 text-sm font-medium ${
    active ? 'bg-[#ece7d8] text-gray-900' : 'text-gray-700 hover:bg-[#f6f1e4]'
  }`
}

export function TeamSidebar({
  name,
  roleLabel,
  canTemplates,
  signout,
}: {
  name: string
  roleLabel: string
  canTemplates: boolean
  signout: () => void | Promise<void>
}) {
  const pathname = usePathname()
  const initial = name.trim().charAt(0).toUpperCase() || '?'
  const [open, setOpen] = useState(false)

  // Close the drawer whenever navigation happens (mobile only). Done during render by comparing
  // to the previous path, React's recommended pattern.
  const [prevPathname, setPrevPathname] = useState(pathname)
  if (pathname !== prevPathname) {
    setPrevPathname(pathname)
    setOpen(false)
  }

  const nav = (
    <nav className="mt-6 space-y-1">
      <Link
        href="/team"
        className={navCls(pathname === '/team' || pathname.startsWith('/team/projects'))}
      >
        Projects
      </Link>
      <Link href="/team/tasks" className={navCls(pathname.startsWith('/team/tasks'))}>
        Tasks
      </Link>
      <Link href="/team/agencies" className={navCls(pathname.startsWith('/team/agencies'))}>
        Agencies
      </Link>
      {canTemplates && (
        <Link href="/team/templates" className={navCls(pathname.startsWith('/team/templates'))}>
          Templates
        </Link>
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
      <div className="flex items-center justify-between border-b border-[#ece7d8] bg-[#f9f6ec] px-4 py-3 lg:hidden">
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
        <div className="border-b border-[#ece7d8] bg-[#f9f6ec] px-4 pb-4 lg:hidden">
          {nav}
          <div className="mt-4">{footer}</div>
        </div>
      )}

      {/* Desktop sidebar */}
      <aside className="hidden w-60 shrink-0 flex-col justify-between border-r border-[#ece7d8] bg-[#f9f6ec] p-4 lg:flex lg:min-h-screen">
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
