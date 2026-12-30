'use client'

import { usePathname } from 'next/navigation'
import type { ReactNode } from 'react'

// The project page runs edge to edge (its header sticks to the top and the comment pane touches the
// right side of the screen). Every other team page keeps the centred container.
export function TeamMain({ children }: { children: ReactNode }) {
  const path = usePathname()
  // The project and agency pages have their own sticky header that spans the full width.
  const bare = /^\/team\/(projects|agencies)\/[^/]+\/?$/.test(path)
  if (bare) return <main className="min-w-0 flex-1 bg-white">{children}</main>
  return (
    <main className="min-w-0 flex-1 bg-white">
      <div className="mx-auto w-full max-w-[1400px] px-4 py-8 sm:px-6 lg:px-10">{children}</div>
    </main>
  )
}
