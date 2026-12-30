import { NextResponse, type NextRequest } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { PREVIEW_TYPES } from '@/lib/preview'

// The picture behind a thumbnail. It runs as the signed-in person, so the same database rules that
// decide who may download a file decide who may see it, then hands the browser a short-lived link.
// Anything a person may not see looks exactly like a file that does not exist.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const LINK_SECONDS = 300

const missing = () => new NextResponse(null, { status: 404 })

export async function GET(req: NextRequest, { params }: { params: Promise<{ fileId: string }> }) {
  const { fileId } = await params
  if (!UUID.test(fileId)) return missing()

  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return missing()

  const table = req.nextUrl.searchParams.get('from') === 'account' ? 'account_files' : 'project_files'
  const { data: row } = await supabase
    .from(table)
    .select('storage_path, file_name, content_type')
    .eq('id', fileId)
    .eq('status', 'ready')
    .maybeSingle()
  if (!row || !PREVIEW_TYPES.includes(row.content_type as string)) return missing()

  // Still marked as a download: a thumbnail shows it anyway, and opening the link itself saves it.
  const { data } = await supabase.storage
    .from('project-files')
    .createSignedUrl(row.storage_path as string, LINK_SECONDS, { download: row.file_name as string })
  if (!data) return missing()

  const res = NextResponse.redirect(data.signedUrl, 302)
  res.headers.set('Cache-Control', `private, max-age=${LINK_SECONDS - 60}`)
  return res
}
