import type { ReactNode } from 'react'

const KNOWN = new Set(['gray', 'purple', 'blue', 'teal', 'amber', 'green', 'red'])

// A status as a pill. Solid = the client status (what the agency sees); light = the internal status.
export function PPPill({ color, label, light }: { color: string | null | undefined; label: string; light?: boolean }) {
  const c = color && KNOWN.has(color) ? color : 'gray'
  return <span className={`pp-pill ${light ? 'pp-l ' : ''}pp-${c}`}>{label}</span>
}

export const LOCK = (
  <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <rect x="5" y="11" width="14" height="9" rx="1" />
    <path d="M8 11V8a4 4 0 0 1 8 0v3" />
  </svg>
)

export const CHECK_SM = (
  <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M5 12l5 5 9-10" />
  </svg>
)

export const TICK = (
  <svg className="pp-ck2" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M5 12l5 5 9-10" />
  </svg>
)

export function Icon16({ children }: { children: ReactNode }) {
  return (
    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      {children}
    </svg>
  )
}
