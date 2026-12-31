// Practice run: reads ClickUp, converts, writes a report file. Changes nothing anywhere.
//
//   CLICKUP_IMPORT_TOKEN=... node tools/clickup-import/practice.mjs \
//     --agencies "First Agency,Second Agency" --out report.md [--snapshot snapshot.json]
//
// --snapshot keeps what was read, so the conversion can be re-run without asking ClickUp again.
// It holds client data: keep it out of the repository.

import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { createReader } from './clickup.mjs'
import { convert } from './convert.mjs'
import { report } from './report.mjs'

const CLIENT_SPACE = process.env.CLICKUP_CLIENT_SPACE || '90146610086'
const INTERNAL_SPACE = process.env.CLICKUP_INTERNAL_SPACE || '90146668277'

const args = Object.fromEntries(process.argv.slice(2).reduce((all, a, i, list) => (a.startsWith('--') ? [...all, [a.slice(2), list[i + 1]]] : all), []))
const wanted = (args.agencies ?? '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean)
if (!wanted.length || !args.out) {
  console.error('Give --agencies "A,B" and --out report.md')
  process.exit(1)
}

async function read() {
  const token = process.env.CLICKUP_IMPORT_TOKEN
  if (!token) throw new Error('CLICKUP_IMPORT_TOKEN is not set.')
  const cu = createReader(token)
  const details = async (tasks, label) => {
    const out = []
    for (const t of tasks) {
      const full = await cu.task(t.id)
      full.comments = await cu.comments(t.id)
      out.push(full)
    }
    console.log(`read ${label}: ${out.length} tasks (${cu.requestCount()} reads so far)`)
    return out
  }

  const folders = await cu.folders(CLIENT_SPACE)
  const missing = wanted.filter((w) => !folders.some((f) => f.name.toLowerCase() === w))
  if (missing.length) throw new Error(`No ClickUp folder called: ${missing.join(', ')}. This key can see: ${folders.map((f) => f.name).join(', ')}`)

  const agencies = []
  for (const folder of folders.filter((f) => wanted.includes(f.name.toLowerCase()))) {
    const lists = []
    for (const list of folder.lists ?? []) {
      lists.push({ id: list.id, name: list.name, tasks: await details(await cu.listTasks(list.id), `${folder.name} / ${list.name}`) })
    }
    agencies.push({ folderId: folder.id, name: folder.name, lists })
  }

  // Internal tasks: every list in the internal space, then only those belonging to these agencies
  // (or linked from them) are read in full.
  const internalLists = [...(await cu.folders(INTERNAL_SPACE)).flatMap((f) => f.lists ?? []), ...(await cu.looseLists(INTERNAL_SPACE))]
  const linked = new Set(agencies.flatMap((a) => a.lists.flatMap((l) => l.tasks.flatMap((t) => (t.linked_tasks ?? []).flatMap((x) => [x.task_id, x.link_id])))))
  const rows = []
  for (const list of internalLists) rows.push(...(await cu.listTasks(list.id)))
  const mine = new Set(rows.filter((t) => !t.parent && (linked.has(t.id) || wanted.some((w) => t.name.toLowerCase().includes(`- ${w} -`)))).map((t) => t.id))
  for (let grew = true; grew; ) {
    grew = false
    for (const t of rows) if (t.parent && mine.has(t.parent) && !mine.has(t.id)) { mine.add(t.id); grew = true }
  }
  const internal = await details(rows.filter((t) => mine.has(t.id)), 'internal tasks')
  return { agencies, internal, requests: cu.requestCount() }
}

const snapshot = args.snapshot && existsSync(args.snapshot) ? JSON.parse(readFileSync(args.snapshot, 'utf8')) : await read()
if (args.snapshot) writeFileSync(args.snapshot, JSON.stringify(snapshot), { mode: 0o600 })

const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date())
const result = convert(snapshot, { today, teamNames: (process.env.TEAM_NAMES ?? '').split(',').filter(Boolean) })
writeFileSync(args.out, report(result, { requests: snapshot.requests, date: today }), { mode: 0o600 })
console.log(`report written: ${args.out}`)
