// Instant checklist ticks. The box changes the moment it is clicked and the save runs behind it.
// An entry says what to show for one item until the page's own data has caught up:
// - `pending` saves are still on their way, `confirmed` is the last state known to be stored;
// - a failed save goes back to `confirmed`, so nothing looks saved that is not;
// - `late` marks a click made while the page was already reloading: that reload may not know about
//   it yet, so its answer must not undo the click.
export type Tick = { shown: boolean; confirmed: boolean; pending: number; late: boolean; by: string | null; at: string | null }
export type Ticks = ReadonlyMap<string, Tick>
export type TickSaved = { done: boolean; by: string | null; at: string | null }

type Item = { id: string; done: boolean; done_by_name: string | null; done_at: string | null }

export function clickTick(ticks: Ticks, item: Item, reloading: boolean): Ticks {
  const was = ticks.get(item.id) ?? { shown: item.done, confirmed: item.done, pending: 0, late: false, by: item.done_by_name, at: item.done_at }
  return new Map(ticks).set(item.id, { ...was, shown: !was.shown, pending: was.pending + 1, late: was.late || reloading })
}

// `saved` is null when the save failed.
export function settleTick(ticks: Ticks, id: string, saved: TickSaved | null): Ticks {
  const was = ticks.get(id)
  if (!was) return ticks
  const pending = Math.max(0, was.pending - 1)
  const next: Tick = saved ? { ...was, pending, confirmed: saved.done, by: saved.by, at: saved.at } : { ...was, pending }
  if (pending === 0) next.shown = next.confirmed
  return new Map(ticks).set(id, next)
}

// A reload is starting now, after these saves, so it will include them.
export function reloadStarts(ticks: Ticks): Ticks {
  return new Map([...ticks].map(([id, t]) => [id, t.pending === 0 ? { ...t, late: false } : t]))
}

// The page has fresh data for these items: it takes over, except for clicks it cannot know about.
export function freshData(ticks: Ticks, ids: string[]): Ticks {
  const next = new Map(ticks)
  for (const id of ids) {
    const t = next.get(id)
    if (t && t.pending === 0 && !t.late) next.delete(id)
  }
  return next.size === ticks.size ? ticks : next
}

export function withTicks<T extends Item>(items: T[], ticks: Ticks): T[] {
  return items.map((it) => {
    const t = ticks.get(it.id)
    if (!t) return it
    const settled = t.shown === t.confirmed
    return { ...it, done: t.shown, done_by_name: settled ? t.by : null, done_at: settled ? t.at : null }
  })
}

export const anyPending = (ticks: Ticks) => [...ticks.values()].some((t) => t.pending > 0)
