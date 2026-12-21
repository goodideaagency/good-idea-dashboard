// Small visual pieces shared by the team screens (status pills, status icons, avatars).
// Colours are the live platform's own (see docs/projects/clickup-replacement/design/README.md).

import type { ReactNode } from 'react'

export const TINT: Record<string, string> = {
  gray: '#f1eee6', purple: '#efecfc', blue: '#eaf2fe', teal: '#e2f6f1', amber: '#fdf3dc', green: '#eaf6e6', red: '#fdecea',
}
const SOLID: Record<string, string> = {
  gray: 'bg-[#87909e]', purple: 'bg-[#7b68ee]', blue: 'bg-[#4194f6]', teal: 'bg-[#1bbc9c]', amber: 'bg-[#e8a317]',
  green: 'bg-[#4fa83d]', red: 'bg-[#d9453b]',
}
const LIGHT: Record<string, string> = {
  gray: 'bg-[#f1f2f4] text-[#4b5563] ring-[#e1e4e8]',
  purple: 'bg-[#efecfc] text-[#4b3bb8] ring-[#d9d3f7]',
  blue: 'bg-[#eaf2fe] text-[#1d5fc4] ring-[#cfe0fb]',
  teal: 'bg-[#e2f6f1] text-[#0f7a63] ring-[#bfe8dd]',
  amber: 'bg-[#fdf3dc] text-[#8a5a00] ring-[#f5e1b0]',
  green: 'bg-[#eaf6e6] text-[#2f7a22] ring-[#cfe9c8]',
  red: 'bg-[#fdecea] text-[#c23b2e] ring-[#f6cdc8]',
}

// Solid pill = the client status (what the agency sees). Light pill = the internal status.
export function StatusPill({ color, label, light }: { color: string | null | undefined; label: string; light?: boolean }) {
  const c = color && SOLID[color] ? color : 'gray'
  const cls = light
    ? `${LIGHT[c]} ring-1 ring-inset`
    : `${SOLID[c]} text-white`
  return (
    <span className={`inline-block whitespace-nowrap rounded-full px-3 py-1 align-middle font-mono text-[12px] uppercase leading-4 tracking-[.025em] ${cls}`}>
      {label}
    </span>
  )
}

function Svg({ children }: { children: ReactNode }) {
  return (
    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" aria-hidden>
      {children}
    </svg>
  )
}

export function StatusIcon({ statusKey }: { statusKey: string }) {
  switch (statusKey) {
    case 'scoping':
      return <Svg><circle cx="12" cy="12" r="8" stroke="#7b68ee" strokeWidth="2.2" /><circle cx="12" cy="12" r="2.6" fill="#7b68ee" /></Svg>
    case 'in_progress':
      return <Svg><circle cx="12" cy="12" r="8" stroke="#4fa83d" strokeWidth="2.2" /><path d="M12 6a6 6 0 0 1 0 12z" fill="#4fa83d" /></Svg>
    case 'scheduled':
      return <Svg><rect x="4.5" y="5.5" width="15" height="14" rx="2" stroke="#1bbc9c" strokeWidth="2" /><path d="M4.5 10h15M9 3.5v4M15 3.5v4" stroke="#1bbc9c" strokeWidth="2" strokeLinecap="round" /></Svg>
    case 'ongoing':
      return <Svg><path d="M20 12a8 8 0 1 1-2.6-5.9" stroke="#1bbc9c" strokeWidth="2.2" strokeLinecap="round" /><path d="M20 4.5V9h-4.5" stroke="#1bbc9c" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" /></Svg>
    case 'reviewing':
      return <Svg><circle cx="12" cy="12" r="8" stroke="#e8a317" strokeWidth="2.2" /><path d="M12 12V6a6 6 0 1 1-6 6z" fill="#e8a317" /></Svg>
    case 'complete':
      return <Svg><circle cx="12" cy="12" r="9" fill="#4fa83d" /><path d="M8 12.5l3 3 5-6" stroke="#fff" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" /></Svg>
    case 'account':
      return <Svg><path d="M5 20V8l7-4 7 4v12M9 20v-5h6v5M9 10h.01M15 10h.01" stroke="#6b7280" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></Svg>
    default: // to_do (Queue) and anything else
      return <Svg><circle cx="12" cy="12" r="8" stroke="#87909e" strokeWidth="2.2" strokeDasharray="3 3" /></Svg>
  }
}

const AV_COLORS = [
  ['#f7cf4a', '#000'], ['#1bbc9c', '#fff'], ['#7b68ee', '#fff'], ['#4194f6', '#fff'], ['#e8a317', '#000'], ['#ece7d8', '#000'],
]
export function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  return ((parts[0]?.[0] ?? '?') + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase()
}
// A round profile picture stand-in: initials on a colour that is the same for the same name.
export function Avatar({ name, size = 28 }: { name: string; size?: number }) {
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
