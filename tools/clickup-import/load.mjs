// Loads a practice-run snapshot into STAGING, or into a practice copy of the live database named with
// --target. Always refuses production. Adds and updates only; --undo removes exactly what it added
// and brings archived agencies back.
//
//   node tools/clickup-import/load.mjs --snapshot s.json --manifest m.json \
//     --staff "Full Name:account_manager:login,Other Name:ads_manager:login" [--archive "A,B"] \
//     [--shared-login "ClickUp name of the one login everything is posted from"]
//     [--shared-owner "Team member who takes over open work assigned to that login"]
//     [--target <project ref>] [--existing-only]
//   node tools/clickup-import/load.mjs --manifest m.json --undo
//
// --existing-only: every agency and account must already be in the database, as they are on the live
// site. Checked before anything is written.
// A login containing "@" is used as the full address and gets no password.
//
// Safe to run again: everything is matched on its ClickUp id. Credit charges are left alone: they keep
// their old ClickUp ids, so going back to the old app stays possible.

import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { createClient } from '@supabase/supabase-js'
import { createReader } from './clickup.mjs'
import { convert } from './convert.mjs'
import { download } from './files.mjs'

const STAGING_REF = 'hxwnweookhphsqnafpon'
const PRODUCTION_REF = 'aquefpqonfmfrfqpwmdi'
const args = Object.fromEntries(process.argv.slice(2).reduce((all, a, i, list) => (a.startsWith('--') ? [...all, [a.slice(2), list[i + 1] ?? true]] : all), []))
const url = process.env.NEXT_PUBLIC_SUPABASE_URL
const ref = url ? new URL(url).hostname.split('.')[0] : null
if (!ref || ref === PRODUCTION_REF || ref !== (args.target ?? STAGING_REF)) {
  console.error('Refusing: this is not the staging database, nor the practice copy named with --target.')
  process.exit(1)
}
const db = createClient(url, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } })

if (!args.manifest) throw new Error('Give --manifest m.json')
const manifest = existsSync(args.manifest) ? JSON.parse(readFileSync(args.manifest, 'utf8')) : {}
for (const k of ['agencies', 'staffUsers', 'archived', 'projects', 'accountFiles']) manifest[k] ??= []
const save = () => writeFileSync(args.manifest, JSON.stringify(manifest, null, 2), { mode: 0o600 })

const must = async (query, what) => {
  const { data, error } = await query
  if (error) throw new Error(`${what}: ${error.message}`)
  return data
}
const chunk = (list, n = 100) => Array.from({ length: Math.ceil(list.length / n) }, (_, i) => list.slice(i * n, i * n + n))

async function undo() {
  // Projects added to agencies that were already there.
  for (const ids of chunk(manifest.projects)) {
    const files = await must(db.from('project_files').select('storage_path').in('project_id', ids), 'files')
    for (const paths of chunk(files.map((f) => f.storage_path))) await db.storage.from('project-files').remove(paths)
    await must(db.from('notifications').delete().in('task_id', ids), 'notifications')
    // Audit cards only lose their link when a project goes, so they are removed first.
    await must(db.from('internal_tasks').delete().in('project_id', ids), 'audits')
    await must(db.from('projects').delete().in('id', ids), 'projects')
  }
  for (const paths of chunk(manifest.accountFiles)) {
    await must(db.from('account_files').delete().in('storage_path', paths), 'account files')
    await db.storage.from('project-files').remove(paths)
  }
  for (const agencyId of manifest.agencies) {
    const projects = await must(db.from('projects').select('id').eq('agency_id', agencyId), 'projects')
    for (const ids of chunk(projects.map((p) => p.id))) {
      const files = await must(db.from('project_files').select('storage_path').in('project_id', ids), 'files')
      for (const paths of chunk(files.map((f) => f.storage_path))) await db.storage.from('project-files').remove(paths)
    }
    const accountFiles = await must(db.from('account_files').select('storage_path').eq('agency_id', agencyId), 'account files')
    if (accountFiles.length) await db.storage.from('project-files').remove(accountFiles.map((f) => f.storage_path))
    await must(db.from('notifications').delete().eq('agency_id', agencyId), 'notifications')
    await must(db.from('agencies').delete().eq('id', agencyId), 'agency')
  }
  if (manifest.archived.length) await must(db.from('agencies').update({ archived: false }).in('id', manifest.archived), 'unarchive')
  for (const id of manifest.staffUsers) await db.auth.admin.deleteUser(id)
  for (const k of Object.keys(manifest)) manifest[k] = []
  save()
  console.log('undone')
}

async function ensureStaff(spec) {
  const byName = new Map()
  const { data } = await db.auth.admin.listUsers({ perPage: 1000 })
  for (const entry of spec) {
    const [name, role, login] = entry.split(':')
    const email = login.includes('@') ? login.toLowerCase() : `${login}@staging.invalid`
    let user = data.users.find((u) => u.email === email)
    if (!user) {
      const made = await db.auth.admin.createUser({ email, ...(login.includes('@') ? {} : { password: process.env.TEAM_TEST_PASSWORD }), email_confirm: true, user_metadata: { full_name: name } })
      if (made.error) throw new Error(`login for ${name}: ${made.error.message}`)
      user = made.data.user
      manifest.staffUsers.push(user.id); save()
      // Making any login also makes an empty agency for it (the sign-up rule). A team member needs none.
      const stubs = await must(db.from('agency_users').select('agency_id').eq('user_id', user.id), 'stub agency')
      for (const stub of stubs) await must(db.from('agencies').delete().eq('id', stub.agency_id), 'stub agency')
    }
    await must(db.from('staff').upsert({ user_id: user.id, display_name: name, role, active: true }), 'staff')
    byName.set(name.toLowerCase(), { id: user.id, name, role })
  }
  return byName
}

async function findOrAdd(table, match, row) {
  let q = db.from(table).select('id')
  for (const [k, v] of Object.entries(match)) q = q.eq(k, v)
  const found = await must(q.maybeSingle(), table)
  if (found) return { id: found.id, added: false }
  return { id: (await must(db.from(table).insert({ ...match, ...row }).select('id').single(), table)).id, added: true }
}

async function load() {
  const snapshot = JSON.parse(readFileSync(args.snapshot, 'utf8'))
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date())
  const spec = String(args.staff ?? '').split(',').filter(Boolean)
  const teamNames = spec.map((s) => s.split(':')[0].split(' ')[0])
  const result = convert(snapshot, { today, teamNames })

  if (args['existing-only']) {
    const missing = []
    for (const agency of result.agencies) {
      const ag = await must(db.from('agencies').select('id').eq('clickup_folder_id', agency.folderId).maybeSingle(), 'agency')
      if (!ag) { missing.push(agency.name); continue }
      for (const account of agency.accounts) {
        const acc = await must(db.from('accounts').select('id').eq('clickup_list_id', account.listId).eq('agency_id', ag.id).maybeSingle(), 'account')
        if (!acc) missing.push(`${agency.name} / ${account.name}`)
      }
    }
    if (missing.length) throw new Error(`Nothing was loaded. Not in the database: ${missing.join(', ')}`)
  }

  const sharedOwner = args['shared-owner'] ? staff.get(String(args['shared-owner']).toLowerCase()) : null
  if (args['shared-owner'] && (!sharedOwner || !args['shared-login'])) throw new Error('--shared-owner needs --shared-login and a name from --staff')

  const nameOf = (name) => (name === args['shared-login'] ? 'Good Idea team' : name)
  const staff = await ensureStaff(spec)
  const manager = [...staff.values()].find((s) => s.role === 'account_manager')
  const statuses = await must(db.from('status_definitions').select('id, kind, key'), 'statuses')
  const status = (kind, key) => statuses.find((s) => s.kind === kind && s.key === key).id
  const soon = (due) => (Date.parse(due) - Date.parse(today)) / 86_400_000 <= 5
  const problems = []
  const fileJobs = []
  const projectIds = []

  for (const agency of result.agencies) {
    const ag = await findOrAdd('agencies', { clickup_folder_id: agency.folderId }, { name: agency.name })
    if (ag.added) { manifest.agencies.push(ag.id); save() }
    if (manager) {
      const has = await must(db.from('staff_grants').select('id').eq('staff_user_id', manager.id).eq('agency_id', ag.id), 'grant')
      if (!has.length) await must(db.from('staff_grants').insert({ staff_user_id: manager.id, agency_id: ag.id, level: 'manage' }), 'grant')
    }

    for (const account of agency.accounts) {
      const acc = await findOrAdd('accounts', { clickup_list_id: account.listId }, { agency_id: ag.id, name: account.name, website: account.website })
      for (const f of account.profileFiles) fileJobs.push({ table: 'account_files', base: `${ag.id}/accounts/${acc.id}`, file: f, row: { agency_id: ag.id, account_id: acc.id, uploader_name: 'Good Idea team', legacy_clickup_attachment_id: f.legacyId } })

      for (const p of account.projects) {
        const where = `${account.name} / ${p.title}`
        const pr = await findOrAdd('projects', { legacy_clickup_client_task_id: p.legacy.client }, {
          agency_id: ag.id, account_id: acc.id, title: p.title, service_key: p.serviceKey,
          client_status_id: status('client', p.clientStatus), client_due_date: p.clientDue,
          client_assignee: manager?.id ?? null, credit_cost: p.creditCost,
          ...(p.createdAt ? { created_at: p.createdAt } : {}),
          ...(p.clientStatus === 'complete' ? { closed_at: p.closedAt ?? p.createdAt } : {}),
        })
        projectIds.push(pr.id)
        if (pr.added) { manifest.projects.push(pr.id); save() }

        await must(db.from('project_internal').update({
          internal_status_id: status('internal', p.internalStatus),
          // A repeating project with no ClickUp date keeps the date the new schedule gave it.
          ...(p.internalDue || !p.repeats ? { internal_due_date: p.internalDue } : {}),
          legacy_clickup_internal_task_id: p.legacy.internal,
        }).eq('project_id', pr.id), `${where} internal`)

        if (p.repeats) {
          await must(db.from('work_recurrence').update({
            ...(p.internalDue ? { anchor_date: p.internalDue } : {}),
            active: p.clientStatus !== 'complete',
          }).eq('project_id', pr.id), `${where} repeat`)
        }

        // A finished project needs no monthly audit, though creating it above makes one.
        if (p.repeats && p.clientStatus === 'complete') {
          await must(db.from('internal_tasks').delete().eq('project_id', pr.id).eq('origin', 'audit'), `${where} audit`)
        }

        p.checklist = p.checklist.filter((c) => String(c.text ?? '').trim())
        if (p.checklist.length) {
          await must(db.from('checklist_items').delete().eq('project_id', pr.id), 'checklist')
          await must(db.from('checklist_items').insert(p.checklist.map((c, i) => ({ project_id: pr.id, position: i, body: c.text.slice(0, 500), done: c.done }))), `${where} checklist`)
        }

        if (p.audit && p.clientStatus !== 'complete') {
          const tasks = await must(db.from('internal_tasks').select('id').eq('account_id', acc.id).eq('origin', 'audit').eq('project_id', pr.id), 'audit')
          if (!tasks.length) problems.push(`${where}: has a ClickUp audit but no audit card in the new app`)
          for (const t of tasks) {
            if (p.audit.due) {
              await must(db.from('internal_tasks').update({ due_date: p.audit.due, status_id: status('internal', soon(p.audit.due) ? 'in_progress' : 'scheduled') }).eq('id', t.id), 'audit date')
              await must(db.from('work_recurrence').update({ anchor_date: p.audit.due }).eq('task_id', t.id), 'audit repeat')
            }
            if (p.audit.checklist.length) {
              await must(db.from('checklist_items').delete().eq('task_id', t.id), 'audit checklist')
              await must(db.from('checklist_items').insert(p.audit.checklist.map((c, i) => ({ task_id: t.id, position: i, body: c.text.slice(0, 500), done: c.done }))), 'audit checklist')
            }
          }
        }

        if (p.answers.length) await must(db.from('project_intake').upsert({ project_id: pr.id, answers: p.answers }), `${where} answers`)

        if (sharedOwner && p.clientStatus !== 'complete' && !p.internalAssignees.some((n) => staff.has(String(n).toLowerCase()))
          && p.internalAssignees.includes(args['shared-login'])) p.internalAssignees = [sharedOwner.name]

        // Work given to the shared login, or to someone who is not on the team here, would sit with no owner.
        if (p.clientStatus !== 'complete' && !p.internalAssignees.some((n) => staff.has(String(n).toLowerCase()))) {
          problems.push(`${where}: nobody owns this (in ClickUp: ${p.internalAssignees.join(', ') || 'no one'})`)
        }
        for (const name of p.internalAssignees) {
          const who = staff.get(String(name).toLowerCase())
          if (who) await must(db.from('project_internal_assignees').upsert({ project_id: pr.id, staff_user_id: who.id }, { onConflict: 'project_id,staff_user_id', ignoreDuplicates: true }), 'assignee')
        }

        const sides = [
          { table: 'project_comments', key: 'comment_id', visibility: 'client', messages: p.comments, files: p.clientFiles },
          { table: 'project_notes', key: 'note_id', visibility: 'internal', messages: p.notes, files: p.internalFiles },
        ]
        for (const side of sides) {
          if (!side.messages.length) continue
          const rows = side.messages.map((m) => {
            const who = m.kind === 'staff' ? staff.get(m.author.toLowerCase()) : null
            return {
              project_id: pr.id, legacy_clickup_comment_id: m.legacyId, body: m.body, created_at: m.createdAt,
              author_user_id: who?.id ?? null,
              author_name: nameOf(m.author),
              ...(side.table === 'project_comments' ? { author_kind: m.kind } : {}),
            }
          })
          await must(db.from(side.table).upsert(rows, { onConflict: 'legacy_clickup_comment_id', ignoreDuplicates: true }), `${where} ${side.table}`)
          const saved = await must(db.from(side.table).select('id, legacy_clickup_comment_id').eq('project_id', pr.id), side.table)
          const idOf = new Map(saved.map((r) => [r.legacy_clickup_comment_id, r.id]))
          for (const m of side.messages) {
            for (const attachment of m.attachments) {
              const f = side.files.find((x) => x.legacyId === attachment)
              if (!f) { problems.push(`${where}: an attached file is missing in ClickUp`); continue }
              fileJobs.push({
                table: 'project_files', base: `${ag.id}/${pr.id}`, file: f,
                row: { project_id: pr.id, visibility: side.visibility, [side.key]: idOf.get(m.legacyId), uploader_name: nameOf(m.author), uploaded_at: m.createdAt },
              })
            }
          }
        }
      }
    }
  }

  // Skip what is already here, then fetch the rest a ClickUp task at a time: ClickUp's file links
  // work once and expire within minutes, so each is asked for just before it is used.
  const byTask = new Map()
  const seen = new Set()
  for (const job of fileJobs) {
    job.stem = `${job.base}/clickup-${job.file.legacyId.replace(/[^\w.-]/g, '_').replace(/\.+/g, '.')}`
    if (seen.has(job.stem)) continue // the same file mentioned in two messages is stored once
    seen.add(job.stem)
    const there = await must(db.from(job.table).select('id').like('storage_path', `${job.stem}.%`), 'file lookup')
    if (!there.length) byTask.set(job.file.task, [...(byTask.get(job.file.task) ?? []), job])
  }
  const wanted = [...byTask.values()].reduce((n, jobs) => n + jobs.length, 0)
  console.log(`records loaded; fetching ${wanted} files`)
  if (wanted && !process.env.CLICKUP_IMPORT_TOKEN) throw new Error('CLICKUP_IMPORT_TOKEN is needed to fetch files.')
  const clickup = wanted ? createReader(process.env.CLICKUP_IMPORT_TOKEN) : null
  let done = 0

  const fetchOne = async (job, url) => {
      try {
        if (!url) throw new Error('no longer attached in ClickUp')
        const got = await download(url)
        const path = `${job.stem}.${got.ext}`
        const up = await db.storage.from('project-files').upload(path, got.bytes, { contentType: got.type, upsert: true })
        if (up.error) throw new Error(up.error.message)
        await must(db.from(job.table).insert({ ...job.row, file_name: job.file.name.slice(0, 255), size_bytes: got.bytes.length, content_type: got.type, storage_path: path, status: 'ready' }), 'file row')
        if (job.table === 'account_files') { manifest.accountFiles.push(path); save() }
        if (++done % 50 === 0) console.log(`  ${done} files`)
      } catch (e) {
        problems.push(`file "${job.file.name}": ${e.message}`)
      }
  }
  for (const [taskId, jobs] of byTask) {
    const fresh = new Map((((await clickup.task(taskId)).attachments) ?? []).map((a) => [String(a.id), a.url]))
    const queue = [...jobs]
    await Promise.all(Array.from({ length: 4 }, async () => {
      for (let job = queue.shift(); job; job = queue.shift()) await fetchOne(job, fresh.get(job.file.legacyId))
    }))
  }

  // The import is not news: take out the alerts the database raised while loading.
  for (const ids of chunk(projectIds)) await must(db.from('notifications').delete().in('task_id', ids).not('team_type', 'is', null), 'alerts')

  for (const name of String(args.archive ?? '').split(',').filter(Boolean)) {
    const hit = await must(db.from('agencies').select('id').eq('name', name).eq('archived', false).is('clickup_folder_id', null), 'archive')
    for (const a of hit) {
      await must(db.from('agencies').update({ archived: true }).eq('id', a.id), 'archive')
      manifest.archived.push(a.id); save()
    }
  }

  console.log(`done: ${projectIds.length} projects, ${done} new files`)
  console.log(`problems: ${problems.length}`)
  for (const p of problems.slice(0, 40)) console.log(`  ${p}`)
}

await (args.undo ? undo() : load())
