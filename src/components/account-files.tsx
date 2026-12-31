'use client'

import { useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import { formatBytes, validateUpload } from '@/lib/files'
import {
  confirmAccountUpload,
  deleteAccountFile,
  getAccountFileUrl,
  prepareAccountUpload,
} from '@/app/dashboard/clients/file-actions'
import { ImagePreview } from '@/components/image-preview'
import { isPreviewImage, previewSrc } from '@/lib/preview'
import { ProfileSection } from '@/components/account-section'

const BUCKET = 'project-files'

export type AccountFileRow = {
  id: string
  file_name: string
  size_bytes: number
  uploader_name: string
  uploaded_at: string
  date: string // "Dec 4"
  mine: boolean
}

const icon = (d: string) => (
  <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d={d} />
  </svg>
)

// The square beside a file that has no picture: its type, in that type's colour.
export function FileBadge({ name }: { name: string }) {
  const ext = name.includes('.') ? name.split('.').pop()!.toLowerCase() : ''
  return <span className={`ap-ft ${ext}`}>{ext.slice(0, 4) || 'file'}</span>
}

// An account's own files: brand guide, keyword reports, logos. Add several at once, download any,
// remove one you added.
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
      setBusy(`Uploading ${i + 1} of ${list.length}…`)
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
    <ProfileSection
      title="Files"
      count={files.length}
      action={
        <>
          <button type="button" className="ap-btn" onClick={() => inputRef.current?.click()} disabled={busy !== null}>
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
        </>
      }
      alerts={errors.map((m, i) => (
        <p key={i} className="ap-err">
          {m}
        </p>
      ))}
    >
      {files.length === 0 ? (
        <p className="ap-empty">No files yet.</p>
      ) : (
        <table className="ap-table">
          <colgroup>
            <col />
            <col className="ap-w-date" />
            <col className="ap-w-size" />
            <col className="ap-w-act" />
          </colgroup>
          <thead>
            <tr>
              <th>File</th>
              <th className="ap-col-wide">Date</th>
              <th className="ap-col-wide">Size</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {files.map((f) => (
              <tr key={f.id}>
                <td>
                  <span className="ap-name" title={f.file_name}>
                    {isPreviewImage(f.file_name) ? (
                      <ImagePreview src={previewSrc(f.id, 'account')} name={f.file_name} sizeLabel={formatBytes(f.size_bytes)} look="file" />
                    ) : (
                      <>
                        <FileBadge name={f.file_name} />
                        <span className="ap-fname">{f.file_name}</span>
                      </>
                    )}
                  </span>
                </td>
                <td className="ap-mu ap-col-wide" title={`Added by ${f.uploader_name}`}>
                  {f.date}
                </td>
                <td className="ap-mu ap-col-wide">{formatBytes(f.size_bytes)}</td>
                <td className="ap-act">
                  <button type="button" className="ap-icon" onClick={() => download(f.id)} aria-label={`Download ${f.file_name}`} title="Download">
                    {icon('M12 4v11M7 10.5l5 5 5-5M5 20h14')}
                  </button>
                  {f.mine && (
                    <button type="button" className="ap-icon" onClick={() => remove(f.id, f.file_name)} aria-label={`Remove ${f.file_name}`} title="Remove" disabled={busy !== null}>
                      {icon('M6 6l12 12M18 6L6 18')}
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </ProfileSection>
  )
}
