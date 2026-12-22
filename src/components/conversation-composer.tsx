'use client'

import { useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import { confirmUpload, postItem, prepareUpload } from '@/app/team/(workspace)/conversation-actions'
import { FRIENDLY_TYPES, formatBytes, validateUpload } from '@/lib/files'

const BUCKET = 'project-files'
const MAX_FILES = 10

// Write a comment or an internal note, optionally with files. The text is saved first; the files
// then go straight from the browser to private storage and are attached one by one.
export function ConversationComposer({
  projectId,
  kind,
  placeholder,
  buttonLabel,
}: {
  projectId: string
  kind: 'comment' | 'note'
  placeholder: string
  buttonLabel: string
}) {
  const router = useRouter()
  const formRef = useRef<HTMLFormElement>(null)
  const [body, setBody] = useState('')
  const [files, setFiles] = useState<File[]>([])
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState<string | null>(null)
  const [errors, setErrors] = useState<string[]>([])
  const [warning, setWarning] = useState<string | null>(null)

  function pick(list: FileList | null) {
    if (!list) return
    const next = [...files]
    const problems: string[] = []
    for (const f of Array.from(list)) {
      const check = validateUpload(f)
      if (!check.ok) problems.push(check.error)
      else if (next.length >= MAX_FILES) problems.push(`You can attach up to ${MAX_FILES} files at a time.`)
      else next.push(f)
    }
    setFiles(next)
    setErrors(problems)
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (busy) return
    setErrors([])
    setWarning(null)
    if (!body.trim()) {
      setErrors(['Write something first.'])
      return
    }
    setBusy(true)
    setStatus('Posting…')

    const posted = await postItem({ projectId, kind, body })
    if (!posted.ok) {
      setBusy(false)
      setStatus(null)
      setErrors([posted.error])
      return
    }
    if (posted.warning) setWarning(posted.warning)

    const failures: string[] = []
    const supabase = createClient()
    for (let i = 0; i < files.length; i++) {
      const f = files[i]
      setStatus(`Uploading ${f.name} (${i + 1} of ${files.length})…`)
      const prep = await prepareUpload({
        projectId,
        kind,
        itemId: posted.id,
        fileName: f.name,
        size: f.size,
        type: f.type,
      })
      if (!prep.ok) {
        failures.push(prep.error)
        continue
      }
      const check = validateUpload(f)
      const { error } = await supabase.storage.from(BUCKET).uploadToSignedUrl(prep.path, prep.token, f, {
        contentType: check.ok ? check.contentType : f.type,
      })
      if (error) {
        failures.push(`“${f.name}” could not be uploaded. Please try again.`)
        continue
      }
      const done = await confirmUpload({ fileId: prep.fileId })
      if (!done.ok) failures.push(done.error)
    }

    setBusy(false)
    setStatus(null)
    setBody('')
    setFiles([])
    if (formRef.current) formRef.current.reset()
    if (failures.length > 0) {
      setErrors([
        `${kind === 'comment' ? 'Comment' : 'Note'} posted, but ${failures.length === 1 ? 'a file' : 'some files'} did not attach:`,
        ...failures,
      ])
    }
    router.refresh()
  }

  return (
    <form ref={formRef} onSubmit={submit} className="mt-4 shrink-0 border-t border-[#f0ece0] pt-4">
      <textarea
        value={body}
        onChange={(e) => setBody(e.target.value)}
        onKeyDown={(e) => {
          if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') formRef.current?.requestSubmit()
        }}
        placeholder={placeholder}
        rows={3}
        maxLength={20000}
        disabled={busy}
        className="w-full resize-none rounded-md border border-[#e7e2d3] bg-white px-3 py-2 text-sm text-gray-900 outline-none focus:border-gray-900 disabled:bg-gray-50"
      />

      {files.length > 0 && (
        <ul className="mt-2 space-y-1">
          {files.map((f, i) => (
            <li key={`${f.name}-${i}`} className="flex items-center justify-between gap-2 text-xs text-gray-700">
              <span className="truncate">
                📎 {f.name} <span className="text-gray-500">{formatBytes(f.size)}</span>
              </span>
              {!busy && (
                <button
                  type="button"
                  onClick={() => setFiles(files.filter((_, j) => j !== i))}
                  className="shrink-0 text-gray-600 underline underline-offset-2"
                >
                  Remove
                </button>
              )}
            </li>
          ))}
        </ul>
      )}

      <div className="mt-3 flex flex-wrap items-center gap-3">
        <label className="cursor-pointer rounded border border-[#e7e2d3] bg-white px-3 py-1.5 text-xs font-semibold text-gray-800 hover:border-gray-400">
          Attach files
          <input
            type="file"
            multiple
            className="sr-only"
            disabled={busy}
            onChange={(e) => {
              pick(e.target.files)
              e.target.value = ''
            }}
          />
        </label>
        <button
          type="submit"
          disabled={busy || !body.trim()}
          className="rounded bg-[#f7cf4a] px-4 py-1.5 text-sm font-semibold text-black hover:brightness-95 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {busy ? 'Working…' : buttonLabel}
        </button>
      </div>
      <p className="mt-3 text-xs text-gray-500">
        **bold**, *italic*, “- ” for bullets, links turn clickable. Never paste passwords or card numbers. Files: up to 25 MB each ({FRIENDLY_TYPES}).
      </p>

      {status && <p className="mt-2 text-xs text-gray-600">{status}</p>}
      {warning && <p className="mt-2 bg-amber-50 px-3 py-2 text-xs text-amber-900">{warning}</p>}
      {errors.length > 0 && (
        <div className="mt-2 space-y-1 bg-red-50 px-3 py-2 text-xs text-red-700">
          {errors.map((m, i) => (
            <p key={i}>{m}</p>
          ))}
        </div>
      )}
    </form>
  )
}
