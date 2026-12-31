'use client'

import { useLayoutEffect, useRef, type HTMLAttributes } from 'react'

// Text you edit in place. The DOM owns the caret; React only writes when the value differs.
export function Editable({ value, onText, ...rest }: { value: string; onText: (v: string) => void } & HTMLAttributes<HTMLSpanElement>) {
  const ref = useRef<HTMLSpanElement>(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (el && el.textContent !== value) el.textContent = value
  }, [value])
  return (
    <span
      ref={ref}
      contentEditable="plaintext-only"
      suppressContentEditableWarning
      spellCheck={false}
      onInput={(e) => onText((e.currentTarget.textContent ?? '').replace(/\n/g, ' '))}
      {...rest}
    />
  )
}
