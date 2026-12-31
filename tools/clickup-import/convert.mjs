// Turns a snapshot of ClickUp into what the new app would hold. Pure: no network, no database.

const lower = (s) => String(s ?? '').trim().toLowerCase()

const CLIENT_STATUS = {
  scoping: 'scoping', 'to do': 'to_do', queue: 'to_do', 'in progress': 'in_progress', ongoing: 'ongoing',
  reviewing: 'reviewing', review: 'reviewing', 'in review': 'reviewing', complete: 'complete', completed: 'complete', closed: 'complete',
}

const SERVICES = [
  [/^white label ppc/, 'wl-ppc'],
  [/^white label meta/, 'wl-meta-ads'],
  [/^ppc account audit/, 'ppc-account-audit'],
  [/^ppc account set ?up/, 'ppc-account-setup'],
  [/^basic tracking/, 'basic-tracking-setup'],
  [/^advanced tracking/, 'advanced-tracking-setup'],
  [/^consulting/, 'consulting-30'],
  [/^ad idea/, 'ad-idea'],
  [/^static ad/, 'static-ad-set'],
  [/^carousel ad/, 'carousel-ad'],
  [/^video ad/, 'video-ad'],
]
// The services that have a repeating schedule in the new app.
const REPEATS = new Set(['wl-ppc', 'wl-meta-ads'])

export const serviceKey = (title) => SERVICES.find(([re]) => re.test(lower(title)))?.[1] ?? null

export function dateNewYork(ms) {
  if (!ms) return null
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date(Number(ms)))
}

const daysBetween = (from, to) => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000)

export function clientStatus(raw, warn) {
  const key = CLIENT_STATUS[lower(raw)]
  if (!key) warn(`Unknown client status "${raw}" (would become Scoping)`)
  return key ?? 'scoping'
}

// Internal status follows the approved model: recurring work rests as Scheduled until 5 days
// before it is due, and finished work is never left sitting in a queue.
export function internalStatus(raw, { client, repeats, due, today }, warn) {
  if (client === 'complete') return 'complete'
  const key = CLIENT_STATUS[lower(raw)]
  if (raw && !key) warn(`Unknown internal status "${raw}" (would become Queue)`)
  if (repeats && due && ['to_do', 'in_progress', 'complete', undefined].includes(key)) {
    return daysBetween(today, due) > 5 ? 'scheduled' : 'in_progress'
  }
  // A repeating project with no date in ClickUp gets one from the new schedule, a week or more out.
  if (repeats && !due) return 'scheduled'
  if (key === 'ongoing') return 'in_progress'
  // In ClickUp the team uses "to do" for live work, so it follows what the client is being told.
  if (!key || key === 'to_do') {
    if (client === 'in_progress' || client === 'ongoing') return 'in_progress'
    if (client === 'reviewing') return 'reviewing'
  }
  return key ?? 'to_do'
}

// ClickUp comments are a list of styled runs. Kept as the app's simple text: **bold**, links, bullets.
export function commentText(segments) {
  let out = ''
  let line = ''
  const attachments = []
  for (const s of segments ?? []) {
    if (s.type === 'attachment' || s.attachment) { if (s.attachment?.id) attachments.push(String(s.attachment.id)); continue }
    if (s.type === 'image' && s.image?.id) { attachments.push(String(s.image.id)); continue }
    const parts = String(s.text ?? '').split('\n')
    parts.forEach((part, i) => {
      if (i > 0) {
        const list = s.attributes?.list
        const kind = typeof list === 'object' ? list?.list : list
        out += (kind ? (kind === 'ordered' ? '1. ' : '- ') : '') + line + '\n'
        line = ''
      }
      if (!part) return
      let text = part
      if (s.attributes?.bold && part.trim()) text = `**${part}**`
      const link = s.attributes?.link
      // A named link, in the form the app draws; plain addresses become clickable on their own.
      if (link && link !== part.trim() && !/^https?:\/\//i.test(part.trim())) text = /[\]\n]/.test(text) || /[\s()]/.test(link) ? `${text} ${link}` : `[${text}](${link})`
      line += text
    })
  }
  return { body: (out + line).trim(), attachments }
}

// Comments from the platform arrive under one shared ClickUp login, with the real writer's name in
// bold on the first line. Anything else was written by the ClickUp user shown.
export function commentAuthor(comment, teamNames) {
  const segs = comment.comment ?? []
  const first = segs[0]
  const labelled = first?.attributes?.bold && String(segs[1]?.text ?? '').startsWith('\n')
  if (labelled) {
    const name = String(first.text).trim()
    const rest = segs.slice(1)
    rest[0] = { ...rest[0], text: rest[0].text.replace(/^\n/, '') }
    const isUs = /^good idea/i.test(name) || teamNames.has(lower(name))
    return { name: isUs ? name : name, kind: isUs ? 'staff' : 'agency', segments: rest }
  }
  return { name: comment.user?.username || comment.user?.email || 'Good Idea team', kind: 'staff', segments: segs }
}

const SECRET_PATTERNS = [
  /\b(password|passwd|pwd|passcode|pw)\b\s*(is\b|[:=–-])\s*\S{3,}/i,
  /\b(username|user ?name|login|email)\b\s*[:=]\s*\S+[\s\S]{0,120}?\b(password|passwd|pwd|pw|pass)\b/i,
]
export const looksLikeSecret = (text) => SECRET_PATTERNS.some((re) => re.test(String(text ?? '')))

// The team's own housekeeping tasks and test data, never real work.
const isTemplate = (name) => /^template\b|\btemplate$/i.test(String(name).trim())

function fieldAnswer(f) {
  const v = f.value
  if (v === undefined || v === null || v === '' || (Array.isArray(v) && !v.length)) return null
  const options = f.type_config?.options ?? []
  const optionName = (x) => options.find((o) => o.id === x || o.orderindex === x || String(o.orderindex) === String(x))
  if (f.type === 'drop_down') return optionName(v)?.name ?? String(v)
  if (f.type === 'labels') return [].concat(v).map((x) => optionName(x)?.label ?? optionName(x)?.name ?? x).join(', ')
  if (f.type === 'checkbox') return v === true || v === 'true' ? 'Yes' : null
  if (f.type === 'date') return dateNewYork(v)
  return typeof v === 'object' ? null : String(v)
}

const checklistOf = (task, subtasks) => [
  ...(task.checklists ?? []).flatMap((c) => (c.items ?? []).map((i) => ({ text: i.name, done: !!i.resolved }))),
  ...subtasks.map((s) => ({ text: s.name, done: ['complete', 'closed'].includes(lower(s.status?.status)) })),
]

export function convert(snapshot, { today, teamNames = [] }) {
  const team = new Set(teamNames.map(lower))
  const warnings = []
  const secrets = []
  const people = new Map()
  const skipped = []
  const usedInternal = new Set()

  const internalById = new Map()
  const childrenOf = new Map()
  const all = [...snapshot.internal, ...snapshot.agencies.flatMap((a) => a.lists.flatMap((l) => l.tasks))]
  for (const t of all) if (t.parent) childrenOf.set(t.parent, [...(childrenOf.get(t.parent) ?? []), t])
  for (const t of snapshot.internal) internalById.set(t.id, t)

  const person = (name, role) => {
    if (!name) return
    const p = people.get(name) ?? { name, assigned: 0, comments: 0 }
    p[role]++
    people.set(name, p)
  }

  const messages = (task, where) => (task.comments ?? [])
    .slice()
    .sort((a, b) => Number(a.date) - Number(b.date))
    .map((c) => {
      const author = commentAuthor(c, team)
      const { body, attachments } = commentText(author.segments)
      if (looksLikeSecret(body)) secrets.push(`${where}: a comment by ${author.name} on ${dateNewYork(c.date)}`)
      if (author.kind === 'staff') person(author.name, 'comments')
      if (body.length > 20000) warnings.push(`${where}: a comment is too long and would be cut off`)
      return {
        legacyId: String(c.id), author: author.name, kind: author.kind, createdAt: new Date(Number(c.date)).toISOString(),
        body: (body || 'Attached a file').slice(0, 20000), attachments,
      }
    })

  const files = (task, where) => (task.attachments ?? []).map((a) => {
    const size = Number(a.size) || 0
    const name = a.title || a.name || 'file'
    if (size > 26214400) warnings.push(`${where}: "${name}" is over 25 MB and could not come across`)
    return { legacyId: String(a.id), task: task.id, name, size, type: a.mimetype || null }
  })

  const agencies = snapshot.agencies.map((agency) => {
    const profileTasks = agency.lists.filter((l) => lower(l.name) === 'client profiles').flatMap((l) => l.tasks)
    const usedProfiles = new Set()
    const accounts = agency.lists.filter((l) => lower(l.name) !== 'client profiles').map((list) => {
      const profile = profileTasks.find((t) => lower(t.name.replace(/^client profile\s*[—–-]\s*/i, '')) === lower(list.name))
      if (profile) usedProfiles.add(profile.id)
      else warnings.push(`${agency.name} / ${list.name}: no profile found`)
      const website = (profile?.custom_fields ?? []).find((f) => /website|url|domain/i.test(f.name) && f.value)?.value ?? null
      if (looksLikeSecret(profile?.markdown_description)) secrets.push(`${agency.name} / ${list.name}: the account profile description`)

      const projects = list.tasks.filter((t) => !t.parent && !isTemplate(t.name)).map((task) => {
        const where = `${agency.name} / ${list.name} / ${task.name}`
        const warn = (m) => warnings.push(`${where}: ${m}`)
        const linked = (task.linked_tasks ?? [])
          .flatMap((l) => [l.task_id, l.link_id])
          .filter((id) => id && id !== task.id && internalById.has(id) && !internalById.get(id).parent)
        const internal = linked.length ? internalById.get(linked[0]) : null
        if (new Set(linked).size > 1) warn('linked to more than one internal task; the first is used')
        if (internal) {
          if (usedInternal.has(internal.id)) warn('its internal task is also linked to another project')
          usedInternal.add(internal.id)
        } else warn('no internal task is linked')

        const key = serviceKey(task.name)
        const client = clientStatus(task.status?.status, warn)
        const repeats = REPEATS.has(key)
        const internalDue = dateNewYork(internal?.due_date)
        if (repeats && client !== 'complete' && !internalDue) warn('repeats but has no internal due date')
        if (!key) warn('not matched to a service, so it would not repeat or get a checklist')

        const subs = internal ? childrenOf.get(internal.id) ?? [] : []
        const auditTask = subs.find((s) => /audit/i.test(s.name))
        for (const a of [...(task.assignees ?? []), ...(internal?.assignees ?? [])]) person(a.username || a.email, 'assigned')

        const answers = []
        let creditCost = null
        for (const f of [...(internal?.custom_fields ?? []), ...(task.custom_fields ?? [])]) {
          if (/^agency( name)?$/i.test(f.name)) continue
          const a = fieldAnswer(f)
          if (a === null) continue
          if (/credit/i.test(f.name) && /cost/i.test(f.name)) { creditCost = Number(a) || null; continue }
          if (looksLikeSecret(`${f.name}: ${a}`)) secrets.push(`${where}: the form answer "${f.name}"`)
          if (!answers.some((x) => x.q === f.name)) answers.push({ q: f.name, a })
        }
        for (const t of [task, internal].filter(Boolean)) {
          if (looksLikeSecret(t.markdown_description)) secrets.push(`${where}: a task description`)
        }

        const clientFiles = files(task, where)
        const internalFiles = internal ? files(internal, where) : []
        return {
          title: task.name, serviceKey: key, repeats,
          clientStatus: client, clientDue: dateNewYork(task.due_date),
          internalStatus: internalStatus(internal?.status?.status, { client, repeats, due: internalDue, today }, warn),
          internalDue,
          createdAt: task.date_created ? new Date(Number(task.date_created)).toISOString() : null,
          closedAt: task.date_closed || task.date_done ? new Date(Number(task.date_closed || task.date_done)).toISOString() : null,
          clientAssignees: (task.assignees ?? []).map((a) => a.username || a.email),
          internalAssignees: (internal?.assignees ?? []).map((a) => a.username || a.email),
          creditCost, answers,
          checklist: internal ? checklistOf(internal, subs.filter((s) => s !== auditTask)) : [],
          audit: auditTask ? { due: dateNewYork(auditTask.due_date), checklist: checklistOf(auditTask, childrenOf.get(auditTask.id) ?? []) } : null,
          comments: messages(task, where),
          notes: internal ? messages(internal, `${where} (internal)`) : [],
          clientFiles, internalFiles,
          legacy: { client: task.id, internal: internal?.id ?? null },
        }
      })

      return { name: list.name, website, profileFiles: profile ? files(profile, `${agency.name} / ${list.name} profile`) : [], projects, listId: list.id }
    })

    for (const p of profileTasks) if (!usedProfiles.has(p.id)) skipped.push(`${agency.name}: profile "${p.name}" matches no account`)
    return { name: agency.name, folderId: agency.folderId, accounts }
  })

  // Internal tasks nothing points at would be left behind, so they are all listed.
  for (const t of snapshot.internal) {
    if (t.parent || usedInternal.has(t.id)) continue
    skipped.push(`Internal task with no client task: "${t.name}" (${t.status?.status})`)
  }

  return { agencies, warnings, skipped, secrets, people: [...people.values()] }
}
