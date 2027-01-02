'use client'

import { useCallback, useEffect, useLayoutEffect, useState, useSyncExternalStore, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { saveTick } from '@/app/team/(workspace)/work-actions'
import type { ChecklistItem } from '@/lib/team-data'
import { anyPending, clickTick, freshData, reloadStarts, settleTick, withTicks, type Ticks } from '@/lib/ticks'

// One store for the page, so the rows, the "3 of 9" and the button at the top change together.
const NONE: Ticks = new Map()
let ticks: Ticks = NONE
let reloading = false
let reloadTimer: ReturnType<typeof setTimeout> | undefined
const listeners = new Set<() => void>()
const subscribe = (fn: () => void) => {
  listeners.add(fn)
  return () => void listeners.delete(fn)
}
function put(next: Ticks) {
  if (next === ticks) return
  ticks = next
  listeners.forEach((fn) => fn())
}

// Once the clicking stops, reload quietly so the rest of the page matches.
const RELOAD_AFTER_MS = 1500

export function useShownItems(items: ChecklistItem[]): ChecklistItem[] {
  return withTicks(items, useSyncExternalStore(subscribe, () => ticks, () => NONE))
}

export function useTicks(items: ChecklistItem[]) {
  const router = useRouter()
  const shown = useShownItems(items)
  const [failed, setFailed] = useState<string | null>(null)
  const [isReloading, startReload] = useTransition()

  useLayoutEffect(() => put(freshData(ticks, items.map((i) => i.id))), [items])

  useEffect(() => {
    if (!isReloading) return
    reloading = true
    return () => void (reloading = false)
  }, [isReloading])

  // Closing the tab mid-save could lose the tick, so the browser asks first.
  useEffect(() => {
    const unload = (e: BeforeUnloadEvent) => {
      if (anyPending(ticks)) e.preventDefault()
    }
    window.addEventListener('beforeunload', unload)
    return () => window.removeEventListener('beforeunload', unload)
  }, [])

  const toggle = useCallback(
    async (item: ChecklistItem) => {
      const done = !(ticks.get(item.id)?.shown ?? item.done)
      clearTimeout(reloadTimer)
      setFailed(null)
      put(clickTick(ticks, item, reloading))
      const res = await saveTick(item.id, done).catch(() => ({ error: 'That change was not saved. Check your connection and try again.' }))
      if (!res) return // signed out: the sign-in page is opening
      put(settleTick(ticks, item.id, 'error' in res ? null : res))
      if ('error' in res) setFailed(res.error)
      if (anyPending(ticks)) return
      clearTimeout(reloadTimer)
      reloadTimer = setTimeout(() => {
        put(reloadStarts(ticks))
        startReload(() => router.refresh())
      }, RELOAD_AFTER_MS)
    },
    [router],
  )

  return { shown, toggle, failed }
}
