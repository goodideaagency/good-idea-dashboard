import { describe, expect, it } from 'vitest'
import { createReader } from './clickup.mjs'
import { commentAuthor, commentText, convert, internalStatus, looksLikeSecret } from './convert.mjs'
import { report } from './report.mjs'

const task = (over) => ({ id: 't', name: 'White Label PPC — Monthly Management', status: { status: 'ongoing' }, comments: [], attachments: [], linked_tasks: [], ...over })
const due = String(Date.parse('2026-02-20T17:00:00Z'))

const snapshot = () => ({
  agencies: [{
    folderId: 'f', name: 'Example Agency', lists: [
      { id: 'l1', name: 'Example Account', tasks: [task({ id: 'c1', linked_tasks: [{ task_id: 'c1', link_id: 'p1' }, { task_id: 'c1', link_id: 'i1' }], comments: [
        { id: 1, date: '1760000000000', user: { username: 'Shared Bot' }, comment: [{ text: 'Pat Example', attributes: { bold: true } }, { text: '\n' }, { text: 'Hello there' }] },
      ] })] },
      { id: 'l2', name: 'Client Profiles', tasks: [task({ id: 'p1', name: 'Client Profile — Example Account', status: { status: 'client profile' } })] },
    ],
  }],
  internal: [
    task({ id: 'i1', name: 'INTERNAL: White Label PPC - Example Agency - Example Account', status: { status: 'to do' }, due_date: due,
      custom_fields: [{ name: 'Goals', type: 'text', value: 'More leads' }, { name: 'Credit cost', type: 'number', value: 3 }, { name: 'Agency', type: 'short_text', value: 'Example Agency' }],
      comments: [{ id: 2, date: '1760000000000', user: { username: 'Sam' }, comment: [{ text: 'password: hunter22' }] }] }),
    task({ id: 's1', parent: 'i1', name: 'Monthly PPC Audit', status: { status: 'to do' }, due_date: due }),
    task({ id: 'i2', name: 'INTERNAL: Left over', status: { status: 'to do' } }),
  ],
})

describe('ClickUp conversion', () => {
  const result = convert(snapshot(), { today: '2026-02-01' })
  const project = result.agencies[0].accounts[0].projects[0]

  it('merges the client task with its internal twin, not the profile it also links to', () => {
    expect(project.legacy).toEqual({ client: 'c1', internal: 'i1' })
    expect(project).toMatchObject({ serviceKey: 'wl-ppc', clientStatus: 'ongoing', internalStatus: 'scheduled', internalDue: '2026-02-20', creditCost: 3 })
    expect(project.answers).toEqual([{ q: 'Goals', a: 'More leads' }])
    expect(project.audit.due).toBe('2026-02-20')
  })

  it('gives a platform comment back to the person who wrote it', () => {
    expect(project.comments[0]).toMatchObject({ author: 'Pat Example', kind: 'agency', body: 'Hello there' })
    expect(project.notes[0]).toMatchObject({ author: 'Sam', kind: 'staff' })
  })

  it('flags likely passwords without repeating them', () => {
    expect(result.secrets).toHaveLength(1)
    expect(report(result, { requests: 1, date: '2026-02-01' })).not.toContain('hunter22')
    expect(looksLikeSecret('We will reset the password tomorrow')).toBe(false)
  })

  it('lists what would be left behind', () => {
    expect(result.skipped.join(' ')).toContain('Left over')
    expect(result.skipped.join(' ')).not.toContain('Monthly PPC Audit')
  })

  it('keeps formatting and notes attached files', () => {
    expect(commentText([{ text: 'See ' }, { text: 'this', attributes: { bold: true } }, { type: 'attachment', attachment: { id: 'a9' } }])).toEqual({ body: 'See **this**', attachments: ['a9'] })
    expect(commentAuthor({ user: { username: 'Sam' }, comment: [{ text: 'Plain note' }] }, new Set()).name).toBe('Sam')
  })

  it('never leaves finished work in a queue', () => {
    const warn = () => {}
    expect(internalStatus('to do', { client: 'complete', repeats: false, due: null, today: '2026-02-01' }, warn)).toBe('complete')
    expect(internalStatus('to do', { client: 'ongoing', repeats: true, due: '2026-02-03', today: '2026-02-01' }, warn)).toBe('in_progress')
    expect(internalStatus('to do', { client: 'in_progress', repeats: false, due: null, today: '2026-02-01' }, warn)).toBe('in_progress')
    expect(internalStatus('to do', { client: 'to_do', repeats: false, due: null, today: '2026-02-01' }, warn)).toBe('to_do')
  })
})

describe('ClickUp reader', () => {
  it('only ever reads, and waits when told to slow down', async () => {
    const calls = []
    const waits = []
    const replies = [{ status: 429, ok: false }, { status: 200, ok: true, json: async () => ({ folders: [] }) }]
    const cu = createReader('k', { fetchImpl: async (url, init) => { calls.push(init.method); return replies.shift() }, sleep: async (ms) => waits.push(ms) })
    await cu.folders('1')
    expect(calls).toEqual(['GET', 'GET'])
    expect(waits).toContain(65_000)
  })
})
