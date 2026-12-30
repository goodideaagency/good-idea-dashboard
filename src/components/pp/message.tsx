import { ImagePreview } from '@/components/image-preview'
import { isPreviewImage, previewSrc } from '@/lib/preview'
import { formatBytes } from '@/lib/files'
import { RichTextView } from '@/components/rich-text-view'
import { Avatar } from '@/components/team-ui'
import { deleteFile, deleteItem, editItem } from '@/app/team/(workspace)/conversation-actions'
import type { CommentItem, FileRow, HistoryEntry, NoteItem } from '@/lib/team-data'
import { formatDateTime } from '@/lib/team-projects'
import { dateOnly, timeOnly } from './format'
import { PPFileLink } from './file-link'

type Item = (CommentItem | NoteItem) & { masked_as?: string | null }

// One message in the mockup's shape: a small profile picture, the name with the date or time on one
// line, the text, any files, and (on hover) Edit / Delete / Edit history.
//   kind "comment": the agency sees it, so a team member shows as "Name (Good Idea)", or as the
//                   assigned account manager with "Posted by …" when that setting is on.
//   kind "note":    team-only project updates, plain names.
export function Message({
  it,
  kind,
  projectId,
  files,
  history,
  isAdmin,
}: {
  it: Item
  kind: 'comment' | 'note'
  projectId: string
  files: FileRow[]
  history: HistoryEntry[]
  isAdmin: boolean
}) {
  const noun = kind === 'comment' ? 'comment' : 'update'
  const masked = kind === 'comment' ? it.masked_as ?? null : null
  const staffAuthor = kind === 'comment' ? (it as CommentItem).author_kind === 'staff' : true
  const shown = kind === 'comment' ? `${masked ?? it.author_label}${staffAuthor ? ' (Good Idea)' : ''}` : it.author_label
  const attached = files.filter((f) => (kind === 'comment' ? f.comment_id === it.id : f.note_id === it.id))

  return (
    <li className="pp-msg">
      <Avatar name={masked ?? it.author_label} size={32} />
      <div className="pp-mc">
        <p className="pp-who">
          <span className="pp-nm">{shown}</span>
          <span className="pp-dt">{kind === 'comment' ? timeOnly(it.created_at) : dateOnly(it.created_at)}</span>
          {it.edited_at && !it.deleted && (
            <span className="pp-by" title={`Edited ${formatDateTime(it.edited_at)}`}>
              edited{it.edit_count && it.edit_count > 1 ? ` ${it.edit_count} times` : ''}
            </span>
          )}
          {masked && <span className="pp-by">Posted by {it.author_label}</span>}
        </p>

        {it.deleted && <p className="pp-deleted">This {noun} was deleted. Only the team can still see it.</p>}
        <div className={`pp-body${it.deleted ? ' pp-gone' : ''}`}>
          <RichTextView text={it.body} />
        </div>

        {attached.length > 0 && (
          <div className="pp-att">
            {attached.map((f) => (
              // A picture is not a chip: the chip's button rules would box it in.
              <span key={f.id} className={isPreviewImage(f.file_name) ? 'pp-thumb' : 'pp-chipf'}>
                {isPreviewImage(f.file_name) ? (
                  <ImagePreview src={previewSrc(f.id)} name={f.file_name} sizeLabel={formatBytes(f.size_bytes)} look="thread" />
                ) : (
                  <PPFileLink fileId={f.id} name={f.file_name} size={f.size_bytes} variant="chip" />
                )}
                {!it.deleted && (isAdmin || it.is_mine) && (
                  <form action={deleteFile} style={{ display: 'inline' }}>
                    <input type="hidden" name="project_id" value={projectId} />
                    <input type="hidden" name="area" value="team" />
                    <input type="hidden" name="file_id" value={f.id} />
                    <button type="submit" className="pp-rmfile" title="Remove this file">
                      remove
                    </button>
                  </form>
                )}
              </span>
            ))}
          </div>
        )}

        {!it.deleted && (it.is_mine || isAdmin || history.length > 0) && (
          <div className="pp-macts">
            {it.is_mine && (
              <details>
                <summary>Edit</summary>
                <form action={editItem}>
                  <input type="hidden" name="project_id" value={projectId} />
                  <input type="hidden" name="area" value="team" />
                  <input type="hidden" name="kind" value={kind} />
                  <input type="hidden" name="id" value={it.id} />
                  <textarea name="body" defaultValue={it.body} rows={4} maxLength={20000} required />
                  <button type="submit" className="pp-btn-s">
                    Save changes
                  </button>
                </form>
              </details>
            )}
            {(it.is_mine || isAdmin) && (
              <details>
                <summary>Delete</summary>
                <form action={deleteItem}>
                  <input type="hidden" name="project_id" value={projectId} />
                  <input type="hidden" name="area" value="team" />
                  <input type="hidden" name="kind" value={kind} />
                  <input type="hidden" name="id" value={it.id} />
                  <p style={{ color: '#374151' }}>
                    Delete this {noun}? {kind === 'comment' ? 'The agency will no longer see it. ' : ''}The team keeps a record.
                  </p>
                  <button type="submit" className="pp-btn-s pp-danger">
                    Yes, delete it
                  </button>
                </form>
              </details>
            )}
            {history.length > 0 && (
              <details>
                <summary>Edit history ({history.length})</summary>
                <ol className="pp-hist">
                  {history.map((v, i) => (
                    <li key={i}>
                      <span>
                        Before the change by {v.edited_by_name} on {formatDateTime(v.edited_at)}:
                      </span>
                      <div className="pp-hb">
                        <RichTextView text={v.body} />
                      </div>
                    </li>
                  ))}
                </ol>
              </details>
            )}
          </div>
        )}
      </div>
    </li>
  )
}
