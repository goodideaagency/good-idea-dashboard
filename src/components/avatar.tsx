'use client'

import { createContext, useContext, type ReactNode } from 'react'
import { initialsOf } from '@/lib/initials'

const AV_COLORS = [
  ['#f7cf4a', '#000'], ['#1bbc9c', '#fff'], ['#7b68ee', '#fff'], ['#4194f6', '#fff'], ['#e8a317', '#000'], ['#ece7d8', '#000'],
]

const Photos = createContext<Record<string, string>>({})

export function PhotoProvider({ photos, children }: { photos: Record<string, string>; children: ReactNode }) {
  return <Photos.Provider value={photos}>{children}</Photos.Provider>
}

// A round profile picture: the person's photo, or their initials on a colour that is the same for the
// same name.
export function Avatar({ name, size = 28 }: { name: string; size?: number }) {
  const photo = useContext(Photos)[name.trim().toLowerCase()]
  if (photo) {
    // eslint-disable-next-line @next/next/no-img-element -- served by our own signed-in route
    return <img src={photo} alt="" title={name} width={size} height={size} className="flex-none rounded-full object-cover" style={{ width: size, height: size }} />
  }
  let h = 0
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0
  const [bg, fg] = AV_COLORS[h % AV_COLORS.length]
  return (
    <span
      className="inline-flex flex-none items-center justify-center rounded-full font-mono font-semibold"
      style={{ width: size, height: size, background: bg, color: fg, fontSize: Math.max(10, Math.round(size * 0.36)) }}
      title={name}
    >
      {initialsOf(name)}
    </span>
  )
}
