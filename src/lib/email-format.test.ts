import { describe, it, expect } from 'vitest'
import { formatFromAddress, summarize, SENDER_NAME, renderNotificationEmail, escapeHtml, COMPANY_ADDRESS, FOOTER_REASON } from './email-format'

describe('formatFromAddress', () => {
  it('adds the Good Idea display name to a bare address', () => {
    expect(formatFromAddress('notifications@itsgoodidea.com')).toBe(
      'Good Idea <notifications@itsgoodidea.com>'
    )
    expect(SENDER_NAME).toBe('Good Idea')
  })

  it('trims stray whitespace', () => {
    expect(formatFromAddress('  notifications@itsgoodidea.com \n')).toBe(
      'Good Idea <notifications@itsgoodidea.com>'
    )
  })

  it('leaves an address that already has a name exactly as written', () => {
    expect(formatFromAddress('Acme Team <hi@itsgoodidea.com>')).toBe('Acme Team <hi@itsgoodidea.com>')
  })
})

const one = [{ taskName: 'PPC Account Audit' }]
const many = [{ taskName: 'PPC Account Audit' }, { taskName: 'PPC Account Audit' }]

describe('summarize without a client name (the in-app title, unchanged)', () => {
  it('matches the original wording', () => {
    expect(summarize('comment', one)).toBe('New comment on PPC Account Audit')
    expect(summarize('comment', many)).toBe('2 new comments on PPC Account Audit')
    expect(summarize('field_change', one)).toBe('Update on PPC Account Audit')
    expect(summarize('field_change', many)).toBe('2 updates on PPC Account Audit')
  })
})

describe('summarize with a client name (the email subject)', () => {
  it('puts the client before the task', () => {
    expect(summarize('comment', one, 'Acme Plumbing')).toBe(
      'New comment on Acme Plumbing: PPC Account Audit'
    )
    expect(summarize('comment', many, 'Acme Plumbing')).toBe(
      '2 new comments on Acme Plumbing: PPC Account Audit'
    )
    expect(summarize('field_change', one, 'Acme Plumbing')).toBe(
      'Update on Acme Plumbing: PPC Account Audit'
    )
    expect(summarize('field_change', many, 'Acme Plumbing')).toBe(
      '2 updates on Acme Plumbing: PPC Account Audit'
    )
  })

  it('does not repeat a client already named in the task', () => {
    expect(summarize('comment', [{ taskName: 'Acme Plumbing PPC Audit' }], 'acme plumbing')).toBe(
      'New comment on Acme Plumbing PPC Audit'
    )
  })

  it('ignores an empty or missing client name', () => {
    expect(summarize('comment', one, '')).toBe('New comment on PPC Account Audit')
    expect(summarize('comment', one, undefined)).toBe('New comment on PPC Account Audit')
  })

  it('keeps a client name with line breaks from breaking the subject', () => {
    const s = summarize('comment', one, 'Acme\r\nBcc: someone@example.com')
    expect(s).not.toMatch(/[\r\n]/)
    expect(s).toBe('New comment on Acme Bcc: someone@example.com: PPC Account Audit')
  })
})

describe('renderNotificationEmail', () => {
  const url = 'https://platform.itsgoodidea.com/dashboard/projects/abc123'

  it('links the heading and adds a View project button to the project page', () => {
    const html = renderNotificationEmail('New comment on Acme: Audit', ['Looks good'], url)
    expect(html).toContain(`href="${url}"`)
    expect(html.match(new RegExp(`href="${url}"`, 'g'))).toHaveLength(2) // heading + button
    expect(html).toContain('View project')
    expect(html).toContain('New comment on Acme: Audit')
    expect(html).toContain('Looks good')
  })

  it('escapes user-typed text so a comment cannot inject markup', () => {
    const html = renderNotificationEmail('Hi <script>x</script>', ['<img src=x onerror=alert(1)>'], url)
    expect(html).not.toContain('<script>')
    expect(html).not.toContain('<img')
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;')
  })

  it('refuses a link that is not a plain absolute http(s) address', () => {
    for (const bad of ['/dashboard/projects/abc123', 'javascript:alert(1)', 'https://x.com/" onclick="y', '']) {
      const html = renderNotificationEmail('Title', ['detail'], bad)
      expect(html).not.toContain('href=')
      expect(html).not.toContain('View project')
      expect(html).toContain('Title')
    }
  })

  it('escapeHtml handles all five special characters', () => {
    expect(escapeHtml(`&<>"'`)).toBe('&amp;&lt;&gt;&quot;&#39;')
  })

  it('puts the logo first, at the top left, without stretching it', () => {
    const logo = 'https://platform.itsgoodidea.com/good-idea-logo-dark.png'
    const html = renderNotificationEmail('Title', ['detail'], url, logo)
    expect(html).toContain(`<img src="${logo}"`)
    expect(html).toContain('alt="Good Idea"')
    expect(html).toContain('width="114" height="24"')
    expect(html.indexOf('<img')).toBeLessThan(html.indexOf('Title'))
  })

  it('leaves the logo out, and still sends, if there is no usable logo address', () => {
    for (const bad of [undefined, '', '/good-idea-logo-dark.png', 'javascript:alert(1)', 'https://x.com/" onerror="y']) {
      const html = renderNotificationEmail('Title', ['detail'], url, bad)
      expect(html).not.toContain('<img')
      expect(html).toContain('Title')
      expect(html).toContain('View project')
    }
  })

  it('ends with why they got the email and the company address', () => {
    const logo = 'https://platform.itsgoodidea.com/good-idea-logo-dark.png'
    const html = renderNotificationEmail('Title', ['detail'], url, logo)
    expect(html).toContain("You got this email because you&#39;re a member of your agency&#39;s account on the Good Idea platform.")
    expect(html).toContain('Good Buddies Corp., West Palm Beach, FL 33411')
    expect(COMPANY_ADDRESS).toBe('Good Buddies Corp., West Palm Beach, FL 33411')
    expect(FOOTER_REASON).toContain('Good Idea platform')
    // footer comes after the button, and carries a small second logo
    expect(html.indexOf('West Palm Beach')).toBeGreaterThan(html.indexOf('View project'))
    expect(html.match(/<img /g)).toHaveLength(2)
  })

  it('still shows the address when there is no logo or no project link', () => {
    for (const html of [
      renderNotificationEmail('Title', ['detail'], url),
      renderNotificationEmail('Title', ['detail'], '', undefined),
    ]) {
      expect(html).toContain('West Palm Beach, FL 33411')
      expect(html).toContain('You got this email because')
      expect(html).not.toContain('<img')
    }
  })
})
