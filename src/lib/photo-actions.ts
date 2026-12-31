'use server'

// Your own profile photo. Both actions act only on the signed-in person.

import { revalidatePath } from 'next/cache'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'

type Result = { ok: true } | { ok: false; error: string }

async function me() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  return user
}

export async function savePhoto(form: FormData): Promise<Result> {
  const user = await me()
  if (!user) return { ok: false, error: 'Please sign in again.' }
  const file = form.get('photo')
  if (!(file instanceof File) || file.size === 0 || file.size > 300 * 1024) return { ok: false, error: 'That picture could not be used.' }
  const bytes = new Uint8Array(await file.arrayBuffer())
  if (!(bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff)) return { ok: false, error: 'That picture could not be used.' }

  const db = createAdminClient()
  const { error: stored } = await db.storage.from('avatars').upload(`${user.id}.jpg`, bytes, { contentType: 'image/jpeg', upsert: true })
  if (stored) return { ok: false, error: 'That did not save. Please try again.' }
  const name = String((user.user_metadata as { full_name?: string })?.full_name ?? '')
  const { error } = await db.from('user_photos').upsert({ user_id: user.id, name, updated_at: new Date().toISOString() })
  if (error) return { ok: false, error: 'That did not save. Please try again.' }
  revalidatePath('/', 'layout')
  return { ok: true }
}

export async function removePhoto(): Promise<Result> {
  const user = await me()
  if (!user) return { ok: false, error: 'Please sign in again.' }
  const db = createAdminClient()
  const { error } = await db.from('user_photos').delete().eq('user_id', user.id)
  if (error) return { ok: false, error: 'That did not save. Please try again.' }
  await db.storage.from('avatars').remove([`${user.id}.jpg`])
  revalidatePath('/', 'layout')
  return { ok: true }
}
