'use client'

import { useEffect, useState, type ReactNode } from 'react'
import { PPSection } from './section'
import { Clamp } from './clamp'

// Project updates: the team's own notes. Newest five, the rest behind "Show N more updates".
// "+ Add update" opens the same writing box as the comments, but only the team ever sees it.
export function UpdatesSection({ count, canPost, list, composer }: { count: number; canPost: boolean; list: ReactNode; composer: ReactNode }) {
  const [open, setOpen] = useState(false)

  // The writing box tells us when it posted or was cancelled.
  useEffect(() => {
    const close = () => setOpen(false)
    window.addEventListener('pp-composer-done', close)
    return () => window.removeEventListener('pp-composer-done', close)
  }, [])

  return (
    <PPSection
      id="c-updates"
      title="Project updates"
      count={count}
      aside={
        <span className="pp-r">
          <span className="pp-team">Team only</span>
          {canPost && (
            <button type="button" className="pp-btn-s" onClick={() => setOpen((o) => !o)}>
              + Add update
            </button>
          )}
        </span>
      }
    >
      {open && <div style={{ marginBottom: 20 }}>{composer}</div>}
      {count === 0 && !open ? (
        <p className="pp-empty">No updates yet.</p>
      ) : (
        <Clamp rows="li.pp-msg" noun="update">
          {list}
        </Clamp>
      )}
    </PPSection>
  )
}
