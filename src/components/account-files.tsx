'use client'

import { useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import { FRIENDLY_TYPES, formatBytes, validateUpload } from '@/lib/files'
import {
  confirmAccountUpload,
  deleteAccountFile,
  getAccountFileUrl,
  prepareAccountUpload,
} from '@/app/dashboard/clients/file-actions'

const BUCKET = 'project-files'

export type AccountFileRow = {
  id: string
  file_name: string
  size_bytes: number
  uploader_name: string
  uploaded_at: string
  mine: boolean
}

function when(iso: string) {
  return new Date(iso).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' })
}

// A client's own files: brand kit, logos, contracts. Download by link, add several at once, remove a
// file you added.
export function AccountFiles({ accountId, files }: { accountId: string; files: AccountFileRow[] }) {
  const router = useRouter()
  const inputRef = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [errors, setErrors] = useState<string[]>([])

  async function upload(list: File[]) {
    setErrors([])
    const problems: string[] = []
    const supabase = createClient()
    for (let i = 0; i < list.length; i++) {
      const f = list[i]
      const check = validateUpload(f)
      if (!check.ok) {
        problems.push(check.error)
        continue
      }
      setBusy(`Uploading ${f.name} (${i + 1} of ${list.length})…`)
      const prep = await prepareAccountUpload({ accountId, fileName: f.name, size: f.size, type: f.type })
      if (!prep.ok) {
        problems.push(prep.error)
        continue
      }
      const { error } = await supabase.storage.from(BUCKET).uploadToSignedUrl(prep.path, prep.token, f, {
        contentType: check.contentType,
      })
      if (error) {
        problems.push(`“${f.name}” could not be uploaded. Please try again.`)
        continue
      }
      const done = await confirmAccountUpload({ fileId: prep.fileId })
      if (!done.ok) problems.push(done.error)
    }
    setBusy(null)
    setErrors(problems)
    router.refresh()
  }

  async function download(id: string) {
    setErrors([])
    const res = await getAccountFileUrl({ fileId: id })
    if (!res.ok) setErrors([res.error])
    else window.location.assign(res.url)
  }

  async function remove(id: string, name: string) {
    if (!window.confirm(`Remove “${name}”? This cannot be undone.`)) return
    setBusy('Removing…')
    const res = await deleteAccountFile({ fileId: id })
    setBusy(null)
    if (!res.ok) setErrors([res.error])
    router.refresh()
  }

  return (
    <div>
      {files.length === 0 ? (
        <p className="text-sm text-gray-400">No files yet.</p>
      ) : (
        <ul className="divide-y divide-[#f2ede0] bg-white rounded-md border border-[#e7e2d3]">
          {files.map((f) => (
            <li key={f.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-sm">
              <button type="button" onClick={() => download(f.id)} className="text-left font-medium text-gray-900 underline-offset-2 hover:underline">
                <span aria-hidden>📎 </span>
                {f.file_name}
              </button>
              <span className="flex items-center gap-3 text-xs text-gray-500">
                <span>
                  {formatBytes(f.size_bytes)} · {f.uploader_name} · {when(f.uploaded_at)}
                </span>
                {f.mine && (
                  <button type="button" onClick={() => remove(f.id, f.file_name)} className="underline underline-offset-2 hover:text-gray-900">
                    remove
                  </button>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}

      <div className="mt-3">
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          disabled={busy !== null}
          className="border border-[#e7e2d3] px-3 py-1.5 text-sm text-gray-700 hover:bg-[#f6f1e4] disabled:opacity-50"
        >
          {busy ?? '+ Add files'}
        </button>
        <input
          ref={inputRef}
          type="file"
          multiple
          className="hidden"
          onChange={(e) => {
            // Copy into a real array first: e.target.files is a live list that clearing the input would empty.
            const selected = Array.from(e.target.files ?? [])
            e.target.value = ''
            if (selected.length > 0) upload(selected)
          }}
        />
        {errors.map((m, i) => (
          <p key={i} className="mt-1 text-xs text-red-600">
            {m}
          </p>
        ))}
        <p className="mt-1 text-xs text-gray-400">Up to 25 MB each. {FRIENDLY_TYPES}.</p>
      </div>
    </div>
  )
}
