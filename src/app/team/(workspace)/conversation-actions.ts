'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { notifyAgency } from '@/lib/project-notify'
import { sendTeamEmailsSoon } from '@/lib/team-emails'
import { maskSensitive, MASK_WARNING } from '@/lib/sensitive'
import { MAX_BODY_CHARS } from '@/lib/rich-text'
import { buildStoragePath, validateUpload } from '@/lib/files'

// Comments, internal notes and files. Everything goes through the signed-in person's own session, so
// the database rules (migration 0028) decide who may do what; these functions tidy the input, hide
// anything that looks like a password or key, and turn a refusal into a plain sentence.

const BUCKET = 'project-files'
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const REFUSED = 'You do not have permission to do that here.'

type Kind = 'comment' | 'note'
type Fail = { ok: false; error: string }

const isUuid = (v: unknown): v is string => typeof v === 'string' && UUID.test(v)
const isKind = (v: unknown): v is Kind => v === 'comment' || v === 'note'
const table = (kind: Kind) => (kind === 'comment' ? 'project_comments' : 'project_notes')

function plainError(message: string | undefined): string {
  if (!message) return 'Something went wrong. Please try again.'
  if (message.includes('row-level security')) return REFUSED
  if (message.includes('violates check constraint') && message.includes('body')) {
    return 'Write something first (up to 20,000 characters).'
  }
  return message
}

// Anyone signed in may TRY; the database rules (migration 0028) decide who may really read, post, edit
// or delete. Team members and the agency's own logins use the same comment and file code, so an
// agency login posts as an agency author and can never reach internal notes (no rule allows it).
async function signedIn() {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  return user ? { userId: user.id } : null
}

// Which side of the app a form came from. Only these two values are accepted, so a form can never
// send someone to an arbitrary address.
type Area = 'team' | 'agency'
const areaOf = (v: unknown): Area => (v === 'agency' ? 'agency' : 'team')
const projectUrl = (area: Area, projectId: string) =>
  area === 'agency' ? `/dashboard/projects/${projectId}` : `/team/projects/${projectId}`
const homeUrl = (area: Area) => (area === 'agency' ? '/dashboard/projects' : '/team')
const loginUrl = (area: Area) => (area === 'agency' ? '/login' : '/team/login')
function revalidateAll() {
  revalidatePath('/team', 'layout')
  revalidatePath('/dashboard', 'layout')
}

function cleanBody(raw: unknown): { ok: true; body: string; masked: number } | Fail {
  if (typeof raw !== 'string') return { ok: false, error: 'Write something first.' }
  const trimmed = raw.trim()
  if (!trimmed) return { ok: false, error: 'Write something first.' }
  if (trimmed.length > MAX_BODY_CHARS) return { ok: false, error: 'That is too long (20,000 characters at most).' }
  const { text, masked } = maskSensitive(trimmed)
  return { ok: true, body: text, masked }
}

// ---------------------------------------------------------------------------------------
// Posting. Called from the composer (a client component), so it returns a result.
// ---------------------------------------------------------------------------------------
export async function postItem(input: {
  projectId: string
  kind: Kind
  body: string
}): Promise<{ ok: true; id: string; warning?: string } | Fail> {
  const ctx = await signedIn()
  if (!ctx) return { ok: false, error: 'Please sign in again.' }
  if (!isUuid(input.projectId) || !isKind(input.kind)) return { ok: false, error: 'That project could not be found.' }
  const cleaned = cleanBody(input.body)
  if (!cleaned.ok) return cleaned

  const supabase = await createClient()
  const { data, error } = await supabase
    .from(table(input.kind))
    .insert({ project_id: input.projectId, author_user_id: ctx.userId, body: cleaned.body })
    .select(input.kind === 'comment' ? 'id, author_kind, author_name' : 'id')
    .single()
  if (error || !data) return { ok: false, error: plainError(error?.message) }

  // A team member's comment on the client side tells the agency (batched, so a burst is one email).
  const row = data as unknown as { id: string; author_kind?: string; author_name?: string }
  if (input.kind === 'comment' && row.author_kind === 'staff') {
    await notifyAgency(input.projectId, { kind: 'comment', actor: row.author_name ?? 'The Good Idea team', text: cleaned.body })
  }
  // An agency's comment alerts the team (the database decides who).
  if (input.kind === 'comment' && row.author_kind === 'agency') sendTeamEmailsSoon()

  revalidateAll()
  return { ok: true, id: row.id, warning: cleaned.masked > 0 ? MASK_WARNING : undefined }
}

// ---------------------------------------------------------------------------------------
// Editing and deleting (plain forms, so they work without JavaScript).
// ---------------------------------------------------------------------------------------
function backTo(area: Area, projectId: string, opts: { error?: string; saved?: string }): never {
  const q = new URLSearchParams()
  if (opts.error) q.set('error', opts.error)
  if (opts.saved) q.set('saved', opts.saved)
  revalidateAll()
  redirect(`${projectUrl(area, projectId)}${q.size ? '?' + q : ''}`)
}

export async function editItem(formData: FormData) {
  const area = areaOf(formData.get('area'))
  const ctx = await signedIn()
  if (!ctx) redirect(loginUrl(area))
  const projectId = formData.get('project_id')
  const kind = formData.get('kind')
  const id = formData.get('id')
  if (!isUuid(projectId)) redirect(homeUrl(area))
  if (!isKind(kind) || !isUuid(id)) backTo(area, projectId, { error: 'That item could not be found.' })
  const cleaned = cleanBody(formData.get('body'))
  if (!cleaned.ok) backTo(area, projectId, { error: cleaned.error })

  const supabase = await createClient()
  const { data, error } = await supabase.from(table(kind)).update({ body: cleaned.body }).eq('id', id).select('id')
  if (error) backTo(area, projectId, { error: plainError(error.message) })
  if (!data || data.length === 0) backTo(area, projectId, { error: REFUSED })
  backTo(area, projectId, {
    saved: cleaned.masked > 0 ? `Saved. ${MASK_WARNING}` : kind === 'comment' ? 'Comment updated.' : 'Note updated.',
  })
}

export async function deleteItem(formData: FormData) {
  const area = areaOf(formData.get('area'))
  const ctx = await signedIn()
  if (!ctx) redirect(loginUrl(area))
  const projectId = formData.get('project_id')
  const kind = formData.get('kind')
  const id = formData.get('id')
  if (!isUuid(projectId)) redirect(homeUrl(area))
  if (!isKind(kind) || !isUuid(id)) backTo(area, projectId, { error: 'That item could not be found.' })

  const supabase = await createClient()
  const { data, error } = await supabase
    .from(table(kind))
    .update({ deleted_at: new Date().toISOString() })
    .eq('id', id)
    .select('id')
  if (error) backTo(area, projectId, { error: plainError(error.message) })
  if (!data || data.length === 0) backTo(area, projectId, { error: REFUSED })
  backTo(area, projectId, { saved: kind === 'comment' ? 'Comment deleted.' : 'Note deleted.' })
}

// ---------------------------------------------------------------------------------------
// Files. Upload is three steps so a file never passes through our server (Vercel caps request
// size, and we do not want the bytes here anyway):
//   1. prepareUpload  check the file, reserve its row and path, hand back a one-time upload token
//   2. the browser sends the file straight to private storage with that token
//   3. confirmUpload  check the stored file is really there and the right size, mark it ready
// ---------------------------------------------------------------------------------------
export async function prepareUpload(input: {
  projectId: string
  kind: Kind
  itemId: string
  fileName: string
  size: number
  type: string
}): Promise<{ ok: true; fileId: string; path: string; token: string } | Fail> {
  const ctx = await signedIn()
  if (!ctx) return { ok: false, error: 'Please sign in again.' }
  if (!isUuid(input.projectId) || !isKind(input.kind) || !isUuid(input.itemId)) {
    return { ok: false, error: 'That project could not be found.' }
  }
  const check = validateUpload({ name: String(input.fileName ?? ''), size: Number(input.size), type: String(input.type ?? '') })
  if (!check.ok) return check

  const supabase = await createClient()
  const { data: project } = await supabase.from('projects').select('agency_id').eq('id', input.projectId).maybeSingle()
  if (!project) return { ok: false, error: 'That project could not be found.' }

  const fileId = crypto.randomUUID()
  const path = buildStoragePath(project.agency_id as string, input.projectId, fileId, check.fileName)
  const { error: insertError } = await supabase.from('project_files').insert({
    id: fileId,
    project_id: input.projectId,
    visibility: input.kind === 'comment' ? 'client' : 'internal',
    comment_id: input.kind === 'comment' ? input.itemId : null,
    note_id: input.kind === 'note' ? input.itemId : null,
    file_name: check.fileName,
    size_bytes: Math.floor(Number(input.size)),
    content_type: check.contentType,
    storage_path: path,
  })
  if (insertError) return { ok: false, error: plainError(insertError.message) }

  const { data: signed, error: signError } = await supabase.storage.from(BUCKET).createSignedUploadUrl(path)
  if (signError || !signed) {
    await supabase.from('project_files').delete().eq('id', fileId)
    return { ok: false, error: 'Could not start the upload. Please try again.' }
  }
  return { ok: true, fileId, path, token: signed.token }
}

export async function confirmUpload(input: { fileId: string }): Promise<{ ok: true } | Fail> {
  const ctx = await signedIn()
  if (!ctx) return { ok: false, error: 'Please sign in again.' }
  if (!isUuid(input.fileId)) return { ok: false, error: 'That file could not be found.' }

  const supabase = await createClient()
  const { data: row } = await supabase
    .from('project_files')
    .select('storage_path, size_bytes, file_name')
    .eq('id', input.fileId)
    .maybeSingle()
  if (!row) return { ok: false, error: 'That file could not be found.' }

  // The file must really be in storage, at the size it claimed. Anything else is cleaned up.
  const { data: info } = await supabase.storage.from(BUCKET).info(row.storage_path as string)
  if (!info || (typeof info.size === 'number' && info.size !== row.size_bytes)) {
    await supabase.storage.from(BUCKET).remove([row.storage_path as string])
    await supabase.from('project_files').delete().eq('id', input.fileId)
    return { ok: false, error: `“${row.file_name}” did not upload completely. Please try again.` }
  }

  const { data, error } = await supabase.from('project_files').update({ status: 'ready' }).eq('id', input.fileId).select('id')
  if (error || !data || data.length === 0) return { ok: false, error: plainError(error?.message) }
  revalidateAll()
  return { ok: true }
}

// A short-lived link that downloads the file. Only works if this person may see the file.
export async function getFileUrl(input: { fileId: string }): Promise<{ ok: true; url: string } | Fail> {
  const ctx = await signedIn()
  if (!ctx) return { ok: false, error: 'Please sign in again.' }
  if (!isUuid(input.fileId)) return { ok: false, error: 'That file could not be found.' }
  const supabase = await createClient()
  const { data: row } = await supabase
    .from('project_files')
    .select('storage_path, file_name')
    .eq('id', input.fileId)
    .eq('status', 'ready')
    .maybeSingle()
  if (!row) return { ok: false, error: 'That file could not be found.' }
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(row.storage_path as string, 60, {
    download: row.file_name as string,
  })
  if (error || !data) return { ok: false, error: 'Could not prepare the download. Please try again.' }
  return { ok: true, url: data.signedUrl }
}

export async function deleteFile(formData: FormData) {
  const area = areaOf(formData.get('area'))
  const ctx = await signedIn()
  if (!ctx) redirect(loginUrl(area))
  const projectId = formData.get('project_id')
  const fileId = formData.get('file_id')
  if (!isUuid(projectId)) redirect(homeUrl(area))
  if (!isUuid(fileId)) backTo(area, projectId, { error: 'That file could not be found.' })

  const supabase = await createClient()
  const { data: row } = await supabase.from('project_files').select('storage_path').eq('id', fileId).maybeSingle()
  if (!row) backTo(area, projectId, { error: REFUSED })
  // Object first, then the row. Both are checked by the database against who uploaded it.
  const { error: removeError } = await supabase.storage.from(BUCKET).remove([row.storage_path as string])
  if (removeError) backTo(area, projectId, { error: plainError(removeError.message) })
  const { data, error } = await supabase.from('project_files').delete().eq('id', fileId).select('id')
  if (error) backTo(area, projectId, { error: plainError(error.message) })
  if (!data || data.length === 0) backTo(area, projectId, { error: REFUSED })
  backTo(area, projectId, { saved: 'File removed.' })
}
