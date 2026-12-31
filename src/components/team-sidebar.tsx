'use client'

import Link from 'next/link'
import { usePathname, useSearchParams } from 'next/navigation'
import { useState } from 'react'
import { Logo } from './logo'
import { ProfileMenu } from './profile-menu'

// The team workspace's side menu, built to the approved design
// (docs/projects/clickup-replacement/design): Work, Audits (account managers and above), the
// Agencies tree (agency, then its clients), Notifications and, for admins, the Admin group.

export type NavAgency = { id: string; name: string; accounts: { id: string; name: string }[] }

const ITEM = 'flex items-center justify-between px-3 py-2 text-sm font-medium text-gray-700 select-none'
const on = (active: boolean) => (active ? 'bg-[#ece7d8] text-gray-900' : 'hover:bg-[#f6f1e4]')
// The site-wide rule makes every button mono and uppercase; menu buttons here are plain text.
const PLAIN = { fontFamily: 'inherit', textTransform: 'none', letterSpacing: 'normal' } as const

function Chev({ open }: { open: boolean }) {
  return (
    <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden className={`flex-none text-gray-400 transition-transform ${open ? '' : '-rotate-90'}`}>
      <path d="M6 9l6 6 6-6" />
    </svg>
  )
}

const ADMIN_ITEMS: { label: string; href: string }[] = [
  { label: 'Team', href: '/team/members' },
  { label: 'Services', href: '/team/services' },
  { label: 'Products', href: '/team/products' },
  { label: 'Transactions', href: '/team/transactions' },
  { label: 'Affiliates', href: '/team/affiliates' },
  { label: 'Intake recovery', href: '/team/intake' },
  { label: 'System', href: '/team/system' },
]

export function TeamSidebar({
  name,
  roleLabel,
  role,
  agencies,
  unread,
  pendingIntake,
  signout,
  photo,
}: {
  photo: string | null
  name: string
  roleLabel: string
  role: 'admin' | 'account_manager' | 'ads_manager'
  agencies: NavAgency[]
  unread: number
  pendingIntake: number
  signout: () => void | Promise<void>
}) {
  const pathname = usePathname()
  const account = useSearchParams().get('account')
  const [open, setOpen] = useState(false)
  const [adminOpen, setAdminOpen] = useState(true)
  const [agenciesOpen, setAgenciesOpen] = useState(true)
  // An agency is open when you are on its page, unless you closed it; true/false here records a click.
  const [toggled, setToggled] = useState<Record<string, boolean>>({})

  // Close the drawer whenever navigation happens (mobile only), the React-recommended pattern.
  const [prevPathname, setPrevPathname] = useState(pathname)
  if (pathname !== prevPathname) {
    setPrevPathname(pathname)
    setOpen(false)
  }

  const nav = (
    <nav className="mt-8 grid gap-1">
      {role === 'admin' && (
        <Link href="/team/agencies?new=1" className="mb-3 block rounded bg-[#f7cf4a] px-3 py-2.5 text-center font-mono text-sm font-semibold uppercase tracking-[.025em] text-black hover:brightness-95">
          + New agency
        </Link>
      )}
      <Link href="/team" className={`${ITEM} ${on(pathname === '/team' || pathname.startsWith('/team/projects'))}`}>
        Work
      </Link>
      {role !== 'ads_manager' && (
        <Link href="/team/audits" className={`${ITEM} ${on(pathname === '/team/audits')}`}>
          Audits
        </Link>
      )}

      <Link href="/team/notifications" className={`${ITEM} ${on(pathname === '/team/notifications')}`}>
        <span>Notifications</span>
        {unread > 0 && <span className="text-[13px] font-semibold text-gray-900">{unread}</span>}
      </Link>

      <div className={`${ITEM} ${on(pathname === '/team/agencies')}`}>
        <Link href="/team/agencies" className="min-w-0 flex-1">
          Agencies
        </Link>
        <button type="button" aria-label={`${agenciesOpen ? 'Hide' : 'Show'} agencies`} aria-expanded={agenciesOpen} onClick={() => setAgenciesOpen((o) => !o)} style={PLAIN} className="-mr-2 flex-none p-2">
          <Chev open={agenciesOpen} />
        </button>
      </div>
      {agenciesOpen &&
        agencies.map((a, i) => {
          const isOpen = toggled[a.id] ?? (pathname.startsWith('/team/agencies/') ? pathname.includes(a.id) : i === 0)
          return (
            <div key={a.id} className="grid gap-1">
              <div className={`${ITEM} pl-7 font-normal ${on(pathname === `/team/agencies/${a.id}` && !account)}`}>
                <Link href={`/team/agencies/${a.id}`} className="min-w-0 flex-1 truncate">
                  {a.name}
                </Link>
                {a.accounts.length > 0 && (
                  <button type="button" aria-label={`${isOpen ? 'Hide' : 'Show'} ${a.name} clients`} aria-expanded={isOpen} onClick={() => setToggled((s) => ({ ...s, [a.id]: !isOpen }))} style={PLAIN} className="-mr-2 flex-none p-2">
                    <Chev open={isOpen} />
                  </button>
                )}
              </div>
              {isOpen &&
                a.accounts.map((c) => (
                  <Link key={c.id} href={`/team/agencies/${a.id}?account=${c.id}`} className={`flex items-center justify-between truncate px-3 py-2 pl-11 text-[13px] hover:bg-[#f6f1e4] hover:text-gray-900 ${account === c.id ? 'font-medium text-gray-900' : 'font-normal text-gray-500'}`}>
                    <span className="truncate">{c.name}</span>
                  </Link>
                ))}
            </div>
          )
        })}
      {agenciesOpen && role === 'admin' && (
        <div className="mt-1 ml-7 border-t border-[#e7e2d3] pt-1">
          <Link href="/team/archived" className={`${ITEM} -ml-7 pl-7 font-normal ${pathname === '/team/archived' ? 'bg-[#ece7d8] text-gray-900' : 'text-gray-500 hover:bg-[#f6f1e4]'}`}>
            Archived
          </Link>
        </div>
      )}

      {role === 'admin' && (
        <>
          <button type="button" onClick={() => setAdminOpen((o) => !o)} aria-expanded={adminOpen} style={PLAIN} className={`${ITEM} w-full ${on(false)}`}>
            <span>Admin</span>
            <Chev open={adminOpen} />
          </button>
          {adminOpen &&
            ADMIN_ITEMS.map((it) => (
              <Link key={it.label} href={it.href} className={`${ITEM} pl-7 font-normal ${on(pathname.startsWith(it.href))}`}>
                <span>{it.label}</span>
                {it.href === '/team/intake' && pendingIntake > 0 && <span className="text-[13px] font-semibold text-gray-900">{pendingIntake}</span>}
              </Link>
            ))}
        </>
      )}
    </nav>
  )

  const footer = (
    <div className="mt-auto border-t border-[#ece7d8] pt-4">
      <ProfileMenu
        name={name}
        detail={roleLabel}
        signout={signout}
        photo={photo}
        sections={[{ heading: 'Account', links: [{ href: '/team/account', label: 'Account details' }] }]}
      />
    </div>
  )

  const brand = (
    <div className="flex items-center gap-2.5 px-2">
      <Logo height={24} />
      <span className="rounded-full border border-[#e7e2d3] px-2 py-0.5 font-mono text-[10px] uppercase tracking-[.05em] text-gray-500">Team</span>
    </div>
  )

  return (
    <>
      {/* Mobile top bar */}
      <div className="flex items-center justify-between border-b border-[#ece7d8] bg-[#f9f5f1] px-4 py-3 lg:hidden">
        {brand}
        <button type="button" aria-label="Open menu" aria-expanded={open} onClick={() => setOpen((o) => !o)} style={PLAIN} className="px-2 py-1 text-sm text-gray-700">
          Menu
        </button>
      </div>
      {open && (
        <div className="flex flex-col border-b border-[#ece7d8] bg-[#f9f5f1] px-4 pb-4 lg:hidden">
          {nav}
          <div className="mt-4">{footer}</div>
        </div>
      )}

      {/* Desktop sidebar: stays put while the page scrolls */}
      <aside className="sticky top-0 hidden h-screen w-64 shrink-0 flex-col overflow-y-auto border-r border-[#ece7d8] bg-[#f9f5f1] px-4 py-6 lg:flex">
        {brand}
        {nav}
        {footer}
      </aside>
    </>
  )
}
