import { describe, expect, it } from 'vitest'
import { feedGroup, feedTime, groupFeed } from './notification-feed'

const NOW = new Date('2026-12-21T17:00:00Z') // noon in Florida

describe('notification feed', () => {
  it('groups by days in Florida time', () => {
    expect(feedGroup('2026-12-21T14:00:00Z', NOW)).toBe('today')
    expect(feedGroup('2026-12-21T03:00:00Z', NOW)).toBe('week') // 10 pm the day before in Florida
    expect(feedGroup('2026-12-14T17:00:00Z', NOW)).toBe('week')
    expect(feedGroup('2026-12-13T17:00:00Z', NOW)).toBe('older')
  })
  it('formats the time shown on each row', () => {
    expect(feedTime('2026-12-21T14:16:00Z', NOW)).toBe('9:16 AM')
    expect(feedTime('2026-12-20T21:20:00Z', NOW)).toBe('Yesterday, 4:20 PM')
    expect(feedTime('2026-12-16T14:00:00Z', NOW)).toBe('Wed, 9:00 AM')
    expect(feedTime('2026-11-30T14:00:00Z', NOW)).toBe('Nov 30, 2026')
  })
  it('drops empty groups and keeps order', () => {
    const g = groupFeed([{ created_at: '2026-12-21T14:00:00Z' }, { created_at: '2026-10-01T14:00:00Z' }], NOW)
    expect(g.map((x) => x.key)).toEqual(['today', 'older'])
  })
})
