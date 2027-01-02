import { describe, expect, it } from 'vitest'
import { anyPending, clickTick, freshData, reloadStarts, settleTick, withTicks, type Ticks } from './ticks'

const item = { id: 'a', done: false, done_by_name: null, done_at: null }
const none: Ticks = new Map()
const saved = (done: boolean) => ({ done, by: done ? 'Jean' : null, at: done ? '2027-01-01T12:00:00Z' : null })
const show = (t: Ticks, it_ = item) => withTicks([it_], t)[0]

describe('instant ticks', () => {
  it('shows the tick at once, then who ticked it once saved', () => {
    let t = clickTick(none, item, false)
    expect(show(t)).toMatchObject({ done: true, done_by_name: null })
    expect(anyPending(t)).toBe(true)
    t = settleTick(t, 'a', saved(true))
    expect(show(t)).toMatchObject({ done: true, done_by_name: 'Jean' })
    expect(anyPending(t)).toBe(false)
  })
  it('goes back when the save fails', () => {
    expect(show(settleTick(clickTick(none, item, false), 'a', null)).done).toBe(false)
  })
  it('keeps the last click of a quick tick and untick', () => {
    let t = clickTick(clickTick(none, item, false), item, false)
    expect(show(t).done).toBe(false)
    t = settleTick(t, 'a', saved(true))
    expect(show(t).done).toBe(false)
    expect(show(settleTick(t, 'a', saved(false))).done).toBe(false)
  })
  it('falls back to what was really stored when only the second save fails', () => {
    const t = settleTick(clickTick(clickTick(none, item, false), item, false), 'a', saved(true))
    expect(show(settleTick(t, 'a', null)).done).toBe(true)
  })
  it('fresh data takes over, so a finished round shows a cleared checklist', () => {
    const t = settleTick(clickTick(none, item, false), 'a', saved(true))
    expect(show(freshData(t, ['a'])).done).toBe(false)
  })
  it('fresh data never undoes a click still being saved, or made during a reload', () => {
    expect(show(freshData(clickTick(none, item, false), ['a'])).done).toBe(true)
    let t = settleTick(clickTick(none, item, true), 'a', saved(true))
    t = freshData(t, ['a'])
    expect(show(t).done).toBe(true)
    expect(freshData(reloadStarts(t), ['a']).size).toBe(0)
  })
})
