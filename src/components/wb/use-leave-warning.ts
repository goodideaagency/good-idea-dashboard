'use client'

import { useEffect } from 'react'

// Asks before unsaved checklist edits are lost: closing the tab, or following a link.
export function useLeaveWarning(dirty: boolean) {
  useEffect(() => {
    if (!dirty) return
    const unload = (e: BeforeUnloadEvent) => e.preventDefault()
    const click = (e: MouseEvent) => {
      const link = (e.target as HTMLElement)?.closest('a[href]')
      if (!link || e.metaKey || e.ctrlKey || e.shiftKey) return
      if (window.confirm('Leave without saving?')) return
      e.preventDefault()
      e.stopPropagation()
    }
    window.addEventListener('beforeunload', unload)
    document.addEventListener('click', click, true)
    return () => {
      window.removeEventListener('beforeunload', unload)
      document.removeEventListener('click', click, true)
    }
  }, [dirty])
}
