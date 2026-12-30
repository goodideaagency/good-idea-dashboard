import { describe, expect, it } from 'vitest'
import { boldParts, inTab, notifGroups, notifTime, typesFor, type NotifRow } from './team-notification-feed'

const now = new Date('2026-12-30T20:00:00Z')
const row = (id: string, createdAt: string, read = false): NotifRow => ({
  id, type: 'comment', title: 't', body: null, href: '/x', actor: null, projectTitle: 'p', meta: '', createdAt, read,
})

describe('team notification feed', () => {
  it('keeps the account manager items from ads managers', () => {
    expect(typesFor('ads_manager')).not.toContain('audit')
    expect(typesFor('account_manager')).toContain('audit')
  })

  it('groups by day and leaves out empty groups', () => {
    const groups = notifGroups([row('a', '2026-12-30T15:00:00Z'), row('b', '2026-12-01T15:00:00Z')], now)
    expect(groups.map((g) => g.label)).toEqual(['Today', 'Older'])
  })

  it('shows older dates without a year', () => {
    expect(notifTime('2026-12-01T15:00:00Z', now)).toBe('Dec 1')
  })

  it('shows read rows only under All', () => {
    expect(inTab(row('a', '2026-12-30T15:00:00Z', true), 'unread')).toBe(false)
    expect(inTab(row('a', '2026-12-30T15:00:00Z', true), 'all')).toBe(true)
  })

  it('bolds the person and the project', () => {
    expect(boldParts('Jordan Lee commented on Landing Page', ['Jordan Lee', 'Landing Page'])).toEqual([
      { text: 'Jordan Lee', bold: true }, { text: ' commented on ', bold: false }, { text: 'Landing Page', bold: true },
    ])
  })
})
