import { describe, expect, it } from 'vitest'
import { alreadyEmailed, groupEmails, teamEmailContent, type QueuedEmail } from './team-email-content'

const row = (over: Partial<QueuedEmail>): QueuedEmail => ({
  notification_id: 'n1', user_id: 'u1', email: 'am@example.com', team_type: 'comment',
  title: 'Dana commented on PPC management', body: 'Please swap the photo', url: '/team/projects/p1',
  project_id: 'p1', source_id: null, account_name: 'Acme Plumbing', agency_name: 'Northwind', ...over,
})

describe('team emails', () => {
  it('names the account in the subject and quotes the comment', () => {
    const c = teamEmailContent([row({})])
    expect(c.subject).toBe('Dana commented on PPC management - Acme Plumbing')
    expect(c.details).toEqual(['"Please swap the photo"', 'Acme Plumbing · Northwind'])
    expect(c.path).toBe('/team/projects/p1')
  })
  it('does not repeat an account already in the title, or break the subject line', () => {
    expect(teamEmailContent([row({ title: 'Acme Plumbing\r\nAds is due today' })]).subject).toBe('Acme Plumbing Ads is due today')
  })
  it('leads with the request when the same order also assigned the person', () => {
    const c = teamEmailContent([row({ team_type: 'assigned', title: 'You were assigned to Ads', body: null }), row({ team_type: 'request', title: 'New project requested: Ads', body: null })])
    expect(c.subject).toContain('New project requested')
    expect(c.details[0]).toBe('You were assigned to Ads')
  })
  it('groups by person and project only', () => {
    expect(groupEmails([row({}), row({ notification_id: 'n2' }), row({ user_id: 'u2' }), row({ project_id: 'p2' })]).map((g) => g.length)).toEqual([2, 1, 1])
  })
  it('skips a new order for admins who already got the order email, and nothing else', () => {
    const admins = new Set(['am@example.com'])
    expect(alreadyEmailed(row({ team_type: 'request', email: 'AM@example.com' }), admins)).toBe(true)
    expect(alreadyEmailed(row({ team_type: 'request', source_id: 'p1' }), admins)).toBe(false)
    expect(alreadyEmailed(row({ team_type: 'comment' }), admins)).toBe(false)
    expect(alreadyEmailed(row({ team_type: 'request' }), new Set())).toBe(false)
  })
})
