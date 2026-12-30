import { describe, it, expect } from 'vitest'
import {
  checklistProgress,
  describeRepeat,
  isRealDate,
  nextScheduledAfter,
  parseChecklistLines,
  parseRepeatInput,
  upcomingDates,
} from './work-schedule'

// These are the SAME examples the database tests use (supabase/tests/recurring_checks.sql), so the
// screen's preview and the database's real schedule agree.
describe('nextScheduledAfter matches the database', () => {
  const weekly = { kind: 'weekly' as const, interval: null, anchor: '2026-01-05' }
  it('weekly', () => {
    expect(nextScheduledAfter(weekly, '2026-01-05')).toBe('2026-01-12')
    expect(nextScheduledAfter(weekly, '2026-01-11')).toBe('2026-01-12')
    expect(nextScheduledAfter(weekly, '2026-01-12')).toBe('2026-01-19')
    expect(nextScheduledAfter(weekly, '2025-12-01')).toBe('2026-01-05')
  })
  it('every N days', () => {
    const r = { kind: 'every_n_days' as const, interval: 10, anchor: '2026-01-01' }
    expect(nextScheduledAfter(r, '2026-01-01')).toBe('2026-01-12') // the 11th is a Sunday
    expect(nextScheduledAfter(r, '2026-01-10')).toBe('2026-01-12')
    expect(nextScheduledAfter(r, '2026-01-12')).toBe('2026-01-21')
  })
  it('monthly on the 31st lands on the last day of shorter months and returns to the 31st', () => {
    const r = { kind: 'monthly' as const, interval: null, anchor: '2026-01-31' }
    expect(nextScheduledAfter(r, '2026-01-31')).toBe('2026-03-02') // Feb 28 is a Saturday
    expect(nextScheduledAfter(r, '2026-03-02')).toBe('2026-03-31')
    expect(nextScheduledAfter(r, '2026-03-30')).toBe('2026-03-31')
    expect(nextScheduledAfter(r, '2026-03-31')).toBe('2026-04-30')
  })
  it('monthly in a leap year, over a year end, and mid-month', () => {
    expect(nextScheduledAfter({ kind: 'monthly', interval: null, anchor: '2028-01-31' }, '2028-01-31')).toBe('2028-02-29')
    const r = { kind: 'monthly' as const, interval: null, anchor: '2026-03-15' }
    expect(nextScheduledAfter(r, '2026-12-15')).toBe('2027-01-15')
    expect(nextScheduledAfter(r, '2026-03-15')).toBe('2026-04-15')
    expect(nextScheduledAfter({ kind: 'monthly', interval: null, anchor: '2026-01-15' }, '2026-01-20')).toBe('2026-02-16')
  })
  it('weekly, every day of a year: always after, within 7 days, on a 7-day step', () => {
    const start = Date.UTC(2026, 0, 5)
    for (let i = 0; i < 360; i++) {
      const d = new Date(start + i * 86_400_000).toISOString().slice(0, 10)
      const r = nextScheduledAfter(weekly, d)
      const gap = (Date.parse(r) - Date.parse(d)) / 86_400_000
      expect(gap).toBeGreaterThan(0)
      expect(gap).toBeLessThanOrEqual(7)
      expect((Date.parse(r) - Date.parse('2026-01-05')) / 86_400_000 % 7).toBe(0)
    }
  })
  it('refuses every 0 days', () => {
    expect(() => nextScheduledAfter({ kind: 'every_n_days', interval: 0, anchor: '2026-01-01' }, '2026-01-02')).toThrow()
  })
})

describe('weekends move to Monday', () => {
  it('moves the one date and keeps the schedule on its own day', () => {
    const r = { kind: 'monthly' as const, interval: null, anchor: '2026-12-30' }
    expect(upcomingDates(r, '2027-01-01', 3)).toEqual(['2027-02-01', '2027-03-01', '2027-03-30'])
  })
  it('counts a weekend date as the Monday it lands on', () => {
    const saturdays = { kind: 'weekly' as const, interval: null, anchor: '2027-01-02' }
    expect(upcomingDates(saturdays, '2027-01-10', 2)).toEqual(['2027-01-11', '2027-01-18'])
    expect(describeRepeat(saturdays)).toBe('Every week on Monday')
  })
  it('never lands on a weekend, and never repeats a date, even every day', () => {
    const daily = { kind: 'every_n_days' as const, interval: 1, anchor: '2027-01-01' }
    expect(upcomingDates(daily, '2027-01-01', 4)).toEqual(['2027-01-01', '2027-01-04', '2027-01-05', '2027-01-06'])
  })
})

describe('upcomingDates', () => {
  it('lists the next dates on or after a day, including that day if it is scheduled', () => {
    const weekly = { kind: 'weekly' as const, interval: null, anchor: '2026-01-05' }
    expect(upcomingDates(weekly, '2026-01-12', 3)).toEqual(['2026-01-12', '2026-01-19', '2026-01-26'])
    expect(upcomingDates(weekly, '2026-01-13', 2)).toEqual(['2026-01-19', '2026-01-26'])
  })
})

describe('describeRepeat', () => {
  it('says it in plain English', () => {
    expect(describeRepeat({ kind: 'weekly', interval: null, anchor: '2026-01-05' })).toBe('Every week on Monday')
    expect(describeRepeat({ kind: 'monthly', interval: null, anchor: '2026-03-15' })).toBe('Every month on the 15th')
    expect(describeRepeat({ kind: 'monthly', interval: null, anchor: '2026-03-01' })).toBe('Every month on the 1st')
    expect(describeRepeat({ kind: 'monthly', interval: null, anchor: '2026-03-22' })).toBe('Every month on the 22nd')
    expect(describeRepeat({ kind: 'monthly', interval: null, anchor: '2026-03-23' })).toBe('Every month on the 23rd')
    expect(describeRepeat({ kind: 'monthly', interval: null, anchor: '2026-01-11' })).toBe('Every month on the 11th')
    expect(describeRepeat({ kind: 'monthly', interval: null, anchor: '2026-01-31' })).toContain('last day of shorter months')
    expect(describeRepeat({ kind: 'every_n_days', interval: 10, anchor: '2026-01-01' })).toBe('Every 10 days')
    expect(describeRepeat({ kind: 'every_n_days', interval: 1, anchor: '2026-01-01' })).toBe('Every day')
  })
})

describe('parseRepeatInput', () => {
  it('accepts the three kinds', () => {
    expect(parseRepeatInput({ kind: 'weekly', interval: '', anchor: '2026-01-05' })).toEqual({ ok: true, kind: 'weekly', interval: null, anchor: '2026-01-05' })
    expect(parseRepeatInput({ kind: 'monthly', interval: '9', anchor: '2026-01-05' })).toEqual({ ok: true, kind: 'monthly', interval: null, anchor: '2026-01-05' })
    expect(parseRepeatInput({ kind: 'every_n_days', interval: ' 14 ', anchor: '2026-01-05' })).toEqual({ ok: true, kind: 'every_n_days', interval: 14, anchor: '2026-01-05' })
  })
  it('refuses anything else, with a plain message', () => {
    for (const bad of [
      { kind: 'yearly', interval: '', anchor: '2026-01-05' },
      { kind: undefined, interval: '', anchor: '2026-01-05' },
      { kind: 'weekly', interval: '', anchor: '' },
      { kind: 'weekly', interval: '', anchor: '2026-02-30' },
      { kind: 'weekly', interval: '', anchor: 'tomorrow' },
      { kind: 'every_n_days', interval: '', anchor: '2026-01-05' },
      { kind: 'every_n_days', interval: '0', anchor: '2026-01-05' },
      { kind: 'every_n_days', interval: '366', anchor: '2026-01-05' },
      { kind: 'every_n_days', interval: '-3', anchor: '2026-01-05' },
      { kind: 'every_n_days', interval: '2.5', anchor: '2026-01-05' },
      { kind: 'every_n_days', interval: 5, anchor: '2026-01-05' },
    ]) {
      const r = parseRepeatInput(bad as never)
      expect(r.ok).toBe(false)
      if (!r.ok) expect(r.error.length).toBeGreaterThan(5)
    }
  })
})

describe('isRealDate', () => {
  it('rejects impossible dates', () => {
    expect(isRealDate('2026-02-28')).toBe(true)
    expect(isRealDate('2028-02-29')).toBe(true)
    expect(isRealDate('2026-02-29')).toBe(false)
    expect(isRealDate('2026-13-01')).toBe(false)
    expect(isRealDate('26-01-01')).toBe(false)
  })
})

describe('parseChecklistLines', () => {
  it('one item per line, ignoring blanks and bullet marks', () => {
    const r = parseChecklistLines('Check spend\n\n  - Review search terms  \r\n[ ] Update the client\n* Send report\n')
    expect(r).toEqual({ ok: true, items: ['Check spend', 'Review search terms', 'Update the client', 'Send report'] })
  })
  it('empty text is an empty checklist', () => {
    expect(parseChecklistLines('  \n \n')).toEqual({ ok: true, items: [] })
  })
  it('refuses too many items or a very long line', () => {
    expect(parseChecklistLines(Array.from({ length: 101 }, (_, i) => `item ${i}`).join('\n')).ok).toBe(false)
    expect(parseChecklistLines('x'.repeat(501)).ok).toBe(false)
    expect(parseChecklistLines('x'.repeat(500)).ok).toBe(true)
  })
})

describe('checklistProgress', () => {
  it('counts what is done', () => {
    expect(checklistProgress([{ done: true }, { done: false }, { done: true }])).toEqual({ done: 2, total: 3 })
    expect(checklistProgress([])).toEqual({ done: 0, total: 0 })
  })
})
