'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import { confirmUpload, postItem, prepareUpload } from '@/app/team/(workspace)/conversation-actions'
import { FRIENDLY_TYPES, formatBytes, validateUpload } from '@/lib/files'

const BUCKET = 'project-files'
const MAX_FILES = 10

const BOLD = (
  <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M7 5h6a3.5 3.5 0 0 1 0 7H7zM7 12h7a3.5 3.5 0 0 1 0 7H7z" />
  </svg>
)
const ITALIC = (
  <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M10 5h8M6 19h8M14 5l-4 14" />
  </svg>
)
const BULLETS = (
  <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M9 6h11M9 12h11M9 18h11" />
    <circle cx="4.5" cy="6" r="1" fill="currentColor" />
    <circle cx="4.5" cy="12" r="1" fill="currentColor" />
    <circle cx="4.5" cy="18" r="1" fill="currentColor" />
  </svg>
)
const CLIP = (
  <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M21 11.5l-8.6 8.6a5.5 5.5 0 0 1-7.8-7.8l9-9a3.7 3.7 0 0 1 5.2 5.2l-9 9a1.8 1.8 0 0 1-2.6-2.6l8.3-8.3" />
  </svg>
)

const isImage = (f: File) => /^image\/(png|jpe?g|gif|webp)$/i.test(f.type)

// The writing box from the approved mockup: the text on top, files waiting to go under it, and a
// toolbar underneath with "Aa" (which shows Bold, Italic and bullets), attach and a yellow Send. Used for the comments to
// the agency and, with "Post update", for the team-only project updates.
//
// The text is stored as light markdown (**bold**, *italic*, "- " bullets, links turn clickable),
// so the toolbar writes those marks around the selection instead of using a rich-text editor. The
// text is saved first; any files then go straight from the browser to private storage.
export function PPComposer({
  projectId,
  kind,
  placeholder,
  sendLabel,
  cancelable,
}: {
  projectId: string
  kind: 'comment' | 'note'
  placeholder: string
  sendLabel: string
  cancelable?: boolean
}) {
  const router = useRouter()
  const areaRef = useRef<HTMLTextAreaElement>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const [body, setBody] = useState('')
  const [files, setFiles] = useState<File[]>([])
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState<string | null>(null)
  const [errors, setErrors] = useState<string[]>([])
  const [warning, setWarning] = useState<string | null>(null)
  const [formatting, setFormatting] = useState(false)

  // Thumbnails of images that are waiting to be sent.
  const previews = useMemo(() => files.map((f) => (isImage(f) ? URL.createObjectURL(f) : null)), [files])
  useEffect(() => () => previews.forEach((u) => u && URL.revokeObjectURL(u)), [previews])

  // Grow the box with the text, up to a limit.
  useEffect(() => {
    const el = areaRef.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = Math.min(el.scrollHeight, 220) + 'px'
  }, [body])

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

  // Put a mark around the selected text (or an empty pair the cursor sits inside).
  function wrap(mark: string) {
    const el = areaRef.current
    if (!el) return
    const { selectionStart: a, selectionEnd: b } = el
    const next = body.slice(0, a) + mark + body.slice(a, b) + mark + body.slice(b)
    setBody(next)
    requestAnimationFrame(() => {
      el.focus()
      el.setSelectionRange(a + mark.length, b + mark.length)
    })
  }
  // Start each selected line with "- ".
  function bullets() {
    const el = areaRef.current
    if (!el) return
    const { selectionStart: a, selectionEnd: b } = el
    const start = body.lastIndexOf('\n', a - 1) + 1
    const endIdx = body.indexOf('\n', b)
    const end = endIdx === -1 ? body.length : endIdx
    const block = body.slice(start, end)
    const lines = block.split('\n')
    const allBullets = lines.every((l) => l.startsWith('- '))
    const out = lines.map((l) => (allBullets ? l.slice(2) : l.startsWith('- ') ? l : '- ' + l)).join('\n')
    setBody(body.slice(0, start) + out + body.slice(end))
    requestAnimationFrame(() => el.focus())
  }

  async function submit(e?: React.FormEvent) {
    e?.preventDefault()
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
      const prep = await prepareUpload({ projectId, kind, itemId: posted.id, fileName: f.name, size: f.size, type: f.type })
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
    if (failures.length > 0) {
      setErrors([`${kind === 'comment' ? 'Comment' : 'Update'} posted, but ${failures.length === 1 ? 'a file' : 'some files'} did not attach:`, ...failures])
    } else if (cancelable) {
      window.dispatchEvent(new CustomEvent('pp-composer-done'))
    }
    router.refresh()
  }

  const ready = !!body.trim() || files.length > 0

  return (
    <form onSubmit={submit} className="pp-editor">
      <textarea
        ref={areaRef}
        className="pp-ed"
        value={body}
        onChange={(e) => setBody(e.target.value)}
        onKeyDown={(e) => {
          if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') submit()
        }}
        placeholder={placeholder}
        rows={3}
        maxLength={20000}
        disabled={busy}
        aria-label={placeholder}
      />

      {files.length > 0 && (
        <div className="pp-chips">
          {files.map((f, i) => (
            <span key={`${f.name}-${i}`} className="pp-chip">
              {previews[i] && (
                // a local preview of a file that has not been uploaded yet, so next/image does not apply
                // eslint-disable-next-line @next/next/no-img-element
                <img className="pp-cth" src={previews[i]!} alt="" />
              )}
              {f.name}
              <span>{formatBytes(f.size)}</span>
              {!busy && (
                <button type="button" title="Remove" onClick={() => setFiles(files.filter((_, j) => j !== i))}>
                  ×
                </button>
              )}
            </span>
          ))}
        </div>
      )}

      {(status || warning || errors.length > 0) && (
        <div className="pp-notes">
          {status && <p className="pp-st">{status}</p>}
          {warning && <p className="pp-warn">{warning}</p>}
          {errors.length > 0 && (
            <div className="pp-bad" style={{ padding: '6px 10px', marginTop: 6 }}>
              {errors.map((m, i) => (
                <p key={i} style={{ margin: 0, padding: 0 }}>
                  {m}
                </p>
              ))}
            </div>
          )}
        </div>
      )}

      {formatting && (
        <div className="pp-tb">
          <button type="button" className="pp-tbtn" title="Bold" aria-label="Bold" onClick={() => wrap('**')}>
            {BOLD}
          </button>
          <button type="button" className="pp-tbtn" title="Italic" aria-label="Italic" onClick={() => wrap('*')}>
            {ITALIC}
          </button>
          <span className="pp-sep" />
          <button type="button" className="pp-tbtn" title="Bulleted list" aria-label="Bulleted list" onClick={bullets}>
            {BULLETS}
          </button>
        </div>
      )}

      <div className="pp-tb">
        <button
          type="button"
          className="pp-tbtn pp-aa"
          title="Text formatting"
          aria-label="Text formatting"
          aria-pressed={formatting}
          onClick={() => setFormatting((v) => !v)}
        >
          Aa
        </button>
        <button type="button" className="pp-tbtn" title={`Attach files (up to 25 MB each: ${FRIENDLY_TYPES})`} aria-label="Attach files" disabled={busy} onClick={() => fileRef.current?.click()}>
          {CLIP}
        </button>
        <input
          ref={fileRef}
          type="file"
          multiple
          tabIndex={-1}
          onChange={(e) => {
            pick(e.target.files)
            e.target.value = ''
          }}
        />
        <span className="pp-sp" />
        {cancelable && (
          <button type="button" className="pp-cancel" onClick={() => window.dispatchEvent(new CustomEvent('pp-composer-done'))}>
            Cancel
          </button>
        )}
        <button type="submit" className={`pp-sendbtn${ready ? ' pp-on' : ''}`} disabled={busy || !ready}>
          {busy ? 'Working…' : sendLabel}
        </button>
      </div>
    </form>
  )
}
