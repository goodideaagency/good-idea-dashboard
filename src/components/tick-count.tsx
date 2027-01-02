'use client'

import type { ChecklistItem } from '@/lib/team-data'
import { checklistProgress } from '@/lib/work-schedule'
import { useShownItems } from './use-ticks'

// "3 of 9" (or "3/9"), changing with each click.
export function TickCount({ items, between = ' of ' }: { items: ChecklistItem[]; between?: string }) {
  const p = checklistProgress(useShownItems(items))
  return <>{`${p.done}${between}${p.total}`}</>
}
