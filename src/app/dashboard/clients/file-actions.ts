'use server'

import { revalidatePath } from 'next/cache'
import { createClient } from '@/lib/supabase/server'
import { buildAccountStoragePath, validateUpload } from '@/lib/files'

// A client's own files (brand kit, logos, contracts). Same three-step upload as comment files, so a
// file never passes through our server:
//   1. prepareAccountUpload  check the file, reserve its row and path, hand back a one-time upload token
//   2. the browser sends the file straight to private storage with that token
//   3. confirmAccountUpload  check the stored file is really there and the right size, mark it ready
// Everything runs as the signed-in person, so the database rules (migration 0032) decide who may do what.

const BUCKET = 'project-files'
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const REFUSED = 'You do not have permission to do that here.'
type Fail = { ok: false; error: string }
const isUuid = (v: unknown): v is string => typeof v === 'string' && UUID.test(v)

function plainError(message: string | undefined): string {
  if (!message) return 'Something went wrong. Please try again.'
  if (message.includes('row-level security')) return REFUSED
  return message
}

async function signedIn() {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  return user ? supabase : null
}

export async function prepareAccountUpload(input: {
  accountId: string
  fileName: string
  size: number
  type: string
}): Promise<{ ok: true; fileId: string; path: string; token: string } | Fail> {
  const supabase = await signedIn()
  if (!supabase) return { ok: false, error: 'Please sign in again.' }
  if (!isUuid(input.accountId)) return { ok: false, error: 'That account could not be found.' }
  const check = validateUpload({ name: String(input.fileName ?? ''), size: Number(input.size), type: String(input.type ?? '') })
  if (!check.ok) return check

  // Only returns the client if this person may see it.
  const { data: account } = await supabase.from('accounts').select('id, agency_id').eq('id', input.accountId).maybeSingle()
  if (!account) return { ok: false, error: 'That account could not be found.' }

  const fileId = crypto.randomUUID()
  const path = buildAccountStoragePath(account.agency_id as string, account.id as string, fileId, check.fileName)
  const { error: insertError } = await supabase.from('account_files').insert({
    id: fileId,
    agency_id: account.agency_id,
    account_id: account.id,
    file_name: check.fileName,
    size_bytes: Math.floor(Number(input.size)),
    content_type: check.contentType,
    storage_path: path,
    uploader_name: 'pending', // the database replaces this with the real name
  })
  if (insertError) return { ok: false, error: plainError(insertError.message) }

  const { data: signed, error: signError } = await supabase.storage.from(BUCKET).createSignedUploadUrl(path)
  if (signError || !signed) {
    await supabase.from('account_files').delete().eq('id', fileId)
    return { ok: false, error: 'Could not start the upload. Please try again.' }
  }
  return { ok: true, fileId, path, token: signed.token }
}

export async function confirmAccountUpload(input: { fileId: string }): Promise<{ ok: true } | Fail> {
  const supabase = await signedIn()
  if (!supabase) return { ok: false, error: 'Please sign in again.' }
  if (!isUuid(input.fileId)) return { ok: false, error: 'That file could not be found.' }

  const { data: row } = await supabase
    .from('account_files')
    .select('storage_path, size_bytes, file_name, account_id')
    .eq('id', input.fileId)
    .maybeSingle()
  if (!row) return { ok: false, error: 'That file could not be found.' }

  const { data: info } = await supabase.storage.from(BUCKET).info(row.storage_path as string)
  if (!info || (typeof info.size === 'number' && info.size !== row.size_bytes)) {
    await supabase.storage.from(BUCKET).remove([row.storage_path as string])
    await supabase.from('account_files').delete().eq('id', input.fileId)
    return { ok: false, error: `“${row.file_name}” did not upload completely. Please try again.` }
  }

  const { data, error } = await supabase.from('account_files').update({ status: 'ready' }).eq('id', input.fileId).select('id')
  if (error || !data || data.length === 0) return { ok: false, error: plainError(error?.message) }
  revalidatePath(`/dashboard/clients/${row.account_id}`)
  return { ok: true }
}

// A short-lived link that downloads the file. Only works for people who may see it.
export async function getAccountFileUrl(input: { fileId: string }): Promise<{ ok: true; url: string } | Fail> {
  const supabase = await signedIn()
  if (!supabase) return { ok: false, error: 'Please sign in again.' }
  if (!isUuid(input.fileId)) return { ok: false, error: 'That file could not be found.' }
  const { data: row } = await supabase
    .from('account_files')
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

export async function deleteAccountFile(input: { fileId: string }): Promise<{ ok: true } | Fail> {
  const supabase = await signedIn()
  if (!supabase) return { ok: false, error: 'Please sign in again.' }
  if (!isUuid(input.fileId)) return { ok: false, error: 'That file could not be found.' }
  const { data: row } = await supabase.from('account_files').select('storage_path, account_id').eq('id', input.fileId).maybeSingle()
  if (!row) return { ok: false, error: REFUSED }
  // Object first, then the row. Both are checked by the database against who uploaded it.
  const { error: removeError } = await supabase.storage.from(BUCKET).remove([row.storage_path as string])
  if (removeError) return { ok: false, error: plainError(removeError.message) }
  const { data, error } = await supabase.from('account_files').delete().eq('id', input.fileId).select('id')
  if (error) return { ok: false, error: plainError(error.message) }
  if (!data || data.length === 0) return { ok: false, error: REFUSED }
  revalidatePath(`/dashboard/clients/${row.account_id}`)
  return { ok: true }
}
