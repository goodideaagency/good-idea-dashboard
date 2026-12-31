'use client'

import { useState } from 'react'

// A value shown as plain text with a pencil. The box appears only while editing: Enter or the tick
// saves, Escape or the cross puts it back.
const ICON = { viewBox: '0 0 24 24', width: 14, height: 14, fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true } as const

export function InlineEdit({
  action, projectId, name, value, text, label, numeric = false,
}: {
  action: (formData: FormData) => void | Promise<void>
  projectId: string
  name: string
  value: string
  text: string
  label: string
  numeric?: boolean
}) {
  const [editing, setEditing] = useState(false)
  if (!editing)
    return (
      <span className="pp-inl">
        <span>{text}</span>
        <button type="button" className="pp-pen" aria-label={`Edit ${label}`} title={`Edit ${label}`} onClick={() => setEditing(true)}>
          <svg {...ICON}><path d="M12 20h9" /><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z" /></svg>
        </button>
      </span>
    )
  return (
    <form action={action} onSubmit={() => setEditing(false)}>
      <input type="hidden" name="project_id" value={projectId} />
      <input
        name={name}
        type={numeric ? 'number' : 'text'}
        {...(numeric ? { min: 0, max: 10000, step: 1 } : { maxLength: 200 })}
        className={numeric ? 'pp-num' : undefined}
        defaultValue={value}
        required
        autoFocus
        aria-label={label}
        onKeyDown={(e) => { if (e.key === 'Escape') setEditing(false) }}
      />
      <button type="submit" className="pp-pen" aria-label="Save" title="Save">
        <svg {...ICON}><path d="M5 12l5 5 9-10" /></svg>
      </button>
      <button type="button" className="pp-pen" aria-label="Cancel" title="Cancel" onClick={() => setEditing(false)}>
        <svg {...ICON}><path d="M6 6l12 12M18 6L6 18" /></svg>
      </button>
    </form>
  )
}
