'use client'

import { usePathname } from 'next/navigation'
import type { ReactNode } from 'react'

// Pages with a sticky header run edge to edge (the project page's comment pane also touches the right
// side of the screen). Every other team page keeps the centred container.
export function TeamMain({ children }: { children: ReactNode }) {
  const path = usePathname()
  // These pages have their own sticky header that spans the full width.
  const bare = /^\/team(\/(agencies|audits|notifications|members|services|products|transactions|intake|affiliates|archived|system)|\/(projects|agencies|affiliates)\/[^/]+)?\/?$/.test(path)
  if (bare) return <main className="min-w-0 flex-1 bg-white">{children}</main>
  return (
    <main className="min-w-0 flex-1 bg-white">
      <div className="mx-auto w-full max-w-[1400px] px-4 py-8 sm:px-6 lg:px-10">{children}</div>
    </main>
  )
}
