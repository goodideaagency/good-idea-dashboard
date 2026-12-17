import { describe, it, expect } from 'vitest'
import { formatFromAddress, summarize, SENDER_NAME, renderNotificationEmail, escapeHtml, COMPANY_ADDRESS, FOOTER_REASON, adminSubject, renderAdminEmail, ADMIN_SENDER_NAME, ADMIN_FOOTER_REASON } from './email-format'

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

describe('formatFromAddress with an explicit name (admin emails)', () => {
  it('sends as Good Idea Admin from the same address', () => {
    expect(ADMIN_SENDER_NAME).toBe('Good Idea Admin')
    expect(formatFromAddress('notifications@itsgoodidea.com', ADMIN_SENDER_NAME)).toBe(
      'Good Idea Admin <notifications@itsgoodidea.com>'
    )
  })

  it('replaces a name that is already there, keeping only the address', () => {
    expect(formatFromAddress('Good Idea <notifications@itsgoodidea.com>', 'Good Idea Admin')).toBe(
      'Good Idea Admin <notifications@itsgoodidea.com>'
    )
  })

  it('strips characters that could break out of the name', () => {
    const f = formatFromAddress('a@b.com', 'Evil" <x@y.com>\r\nBcc: z@z.com')
    expect(f).not.toMatch(/[\r\n"]/)
    expect(f.endsWith('<a@b.com>')).toBe(true)
  })

  it('leaves the default behaviour alone when no name is given', () => {
    expect(formatFromAddress('a@b.com')).toBe('Good Idea <a@b.com>')
  })
})

describe('adminSubject', () => {
  it('matches the requested format for a new service', () => {
    expect(adminSubject('service_added', 'Acme Plumbing', 'White Label PPC')).toBe(
      'New Service Added: Acme Plumbing - White Label PPC'
    )
  })

  it('uses the same shape for a credit project', () => {
    expect(adminSubject('credit_project', 'Acme Plumbing', 'PPC Account Audit')).toBe(
      'New Credit Project: Acme Plumbing - PPC Account Audit'
    )
  })

  it('flattens line breaks typed into a client name', () => {
    const s = adminSubject('service_added', 'Acme\r\nBcc: x@y.com', 'PPC')
    expect(s).not.toMatch(/[\r\n]/)
  })
})

describe('adminSubject: every event type', () => {
  it('uses the prefix: first - second shape', () => {
    expect(adminSubject('payment_failed', 'Digitac', 'White Label PPC')).toBe('Payment Failed: Digitac - White Label PPC')
    expect(adminSubject('cancellation_scheduled', 'Digitac', 'White Label PPC')).toBe('Cancellation Scheduled: Digitac - White Label PPC')
    expect(adminSubject('subscription_canceled', 'Digitac', 'White Label PPC')).toBe('Subscription Canceled: Digitac - White Label PPC')
    expect(adminSubject('agency_signup', 'Digitac', 'Credit plan')).toBe('New Agency Signed Up: Digitac - Credit plan')
    expect(adminSubject('client_added', 'Acme Plumbing', 'Digitac')).toBe('New Client Added: Acme Plumbing - Digitac')
    expect(adminSubject('intake_failed', 'Acme Plumbing', 'PPC')).toBe('Intake Not Synced: Acme Plumbing - PPC')
    expect(adminSubject('credits_blocked', 'Acme Plumbing', 'PPC')).toBe('Not Enough Credits: Acme Plumbing - PPC')
  })
})

describe('renderAdminEmail', () => {
  const base = {
    heading: 'New Service Added: Acme - PPC',
    rows: [
      { label: 'Agency', value: 'Digitac' },
      { label: 'Client', value: 'Acme Plumbing' },
      { label: 'Credits', value: '' },
    ],
    button: { label: 'View client', url: 'https://platform.itsgoodidea.com/admin/accounts/abc' },
    link: { label: 'Open the task in ClickUp', url: 'https://app.clickup.com/t/xyz' },
    logoUrl: 'https://platform.itsgoodidea.com/good-idea-logo-dark.png',
  }

  it('shows the details, the buttons, and the admin footer', () => {
    const html = renderAdminEmail(base)
    expect(html).toContain('Digitac')
    expect(html).toContain('Acme Plumbing')
    expect(html).toContain('View client')
    expect(html).toContain('href="https://app.clickup.com/t/xyz"')
    expect(html).toContain('admin on the Good Idea platform')
    expect(ADMIN_FOOTER_REASON).toContain('admin')
    expect(html).toContain('West Palm Beach, FL 33411')
  })

  it('leaves out rows that have no value', () => {
    expect(renderAdminEmail(base)).not.toContain('Credits')
  })

  it('escapes everything an agency can type', () => {
    const html = renderAdminEmail({
      ...base,
      heading: 'Hi <script>x</script>',
      rows: [{ label: 'Client', value: '<img src=x onerror=alert(1)>' }],
    })
    expect(html).not.toContain('<script>')
    expect(html).not.toContain('<img src=x')
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;')
  })

  it('drops a link or logo that is not a plain absolute address', () => {
    const html = renderAdminEmail({
      ...base,
      button: { label: 'View client', url: '/admin/accounts/abc' },
      link: { label: 'x', url: 'javascript:alert(1)' },
      logoUrl: '',
    })
    expect(html).not.toContain('href=')
    expect(html).not.toContain('<img')
    expect(html).toContain('Digitac')
  })
})
