'use client'

// The items of a checklist or audit: type to edit, Enter for the next, drag to reorder.

import { useEffect, useRef, useState } from 'react'
import { Editable } from './editable'

export type Item = { id: string; text: string }
// Ids by position for what was loaded, so the server and browser draw the same thing.
export const toItems = (texts: string[]): Item[] => texts.map((text, i) => ({ id: `i${i}`, text }))

export function ItemList({ items, onChange }: { items: Item[]; onChange: (items: Item[]) => void }) {
  const [dragging, setDragging] = useState<string | null>(null)
  const [over, setOver] = useState<string | null>(null)
  const focus = useRef<string | null>(null)
  const root = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const key = focus.current
    if (!key) return
    focus.current = null
    const el = root.current?.querySelector<HTMLElement>(`[data-f="${key}"]`)
    if (!el) return
    el.focus()
    const range = document.createRange()
    range.selectNodeContents(el)
    range.collapse(false)
    window.getSelection()?.removeAllRanges()
    window.getSelection()?.addRange(range)
  })

  // The first thing typed on the empty line becomes an item at once, so Save never misses it.
  const start = (el: HTMLElement) => {
    const text = (el.textContent ?? '').replace(/\n/g, ' ')
    if (!text) return
    el.textContent = ''
    const added = { id: crypto.randomUUID(), text }
    focus.current = added.id
    onChange([...items, added])
  }

  return (
    <div className="items" ref={root}>
      {items.map((item, i) => (
        <div
          key={item.id}
          className={`ci${over === item.id ? ' over' : ''}`}
          onDragOver={(e) => {
            if (!dragging) return
            e.preventDefault()
            setOver(item.id)
          }}
          onDrop={(e) => {
            e.preventDefault()
            const moved = items.find((x) => x.id === dragging)
            setDragging(null)
            setOver(null)
            if (!moved || moved.id === item.id) return
            const rest = items.filter((x) => x.id !== moved.id)
            const to = items.findIndex((x) => x.id === item.id)
            onChange([...rest.slice(0, to), moved, ...rest.slice(to)])
          }}
        >
          <button
            type="button"
            className="grip2"
            draggable
            title="Drag to move"
            aria-label="Move"
            onDragStart={(e) => {
              setDragging(item.id)
              e.dataTransfer.effectAllowed = 'move'
              e.dataTransfer.setData('text/plain', item.id)
              const row = e.currentTarget.closest('.ci')
              if (row) e.dataTransfer.setDragImage(row, 40, 10)
            }}
            onDragEnd={() => {
              setDragging(null)
              setOver(null)
            }}
          >
            <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" aria-hidden="true">
              <path d="M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01" />
            </svg>
          </button>
          <span className="mk" />
          <Editable
            className="tx"
            data-f={item.id}
            data-ph="Item"
            value={item.text}
            onText={(text) => onChange(items.map((x) => (x.id === item.id ? { ...x, text } : x)))}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                const added = { id: crypto.randomUUID(), text: '' }
                focus.current = added.id
                onChange([...items.slice(0, i + 1), added, ...items.slice(i + 1)])
              }
              if (e.key === 'Backspace' && !e.currentTarget.textContent) {
                e.preventDefault()
                focus.current = items[i - 1]?.id ?? null
                onChange(items.filter((x) => x.id !== item.id))
              }
            }}
          />
          <button type="button" className="del" aria-label="Remove item" onClick={() => onChange(items.filter((x) => x.id !== item.id))}>
            ×
          </button>
        </div>
      ))}
      <div className="ci new">
        <span className="mk" />
        <span
          className="tx"
          contentEditable="plaintext-only"
          suppressContentEditableWarning
          spellCheck={false}
          data-ph="Add an item"
          aria-label="Add an item"
          onInput={(e) => start(e.currentTarget)}
          onKeyDown={(e) => e.key === 'Enter' && e.preventDefault()}
        />
      </div>
    </div>
  )
}
