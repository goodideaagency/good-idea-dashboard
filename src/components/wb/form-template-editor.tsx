'use client'

// A form template on its own page: the form builder, with "Used by" and Delete when unused.

import { useRouter } from 'next/navigation'
import { useRef, useState } from 'react'
import { deleteTemplate } from '@/app/team/(workspace)/services/actions'
import type { FormSummary } from '@/lib/forms-data'
import { FormBuilder } from './form-builder'

const LIST = '/team/services?view=templates'

export function FormTemplateEditor({ form, usedBy, monthly }: { form: FormSummary; usedBy: string[]; monthly: boolean }) {
  const router = useRouter()
  const flush = useRef<(() => Promise<boolean>) | null>(null)
  const savedId = useRef<string | null>(null)
  const [error, setError] = useState('')

  const remove = async () => {
    await flush.current?.()
    const id = savedId.current
    if (id) {
      if (!window.confirm('Delete this template?')) return
      const res = await deleteTemplate('form', id).catch(() => null)
      if (!res?.ok) return setError(res?.error ?? 'That did not delete. Please try again.')
    }
    router.push(LIST)
  }

  return (
    <FormBuilder
      initial={form}
      back={{ label: 'Templates', href: LIST }}
      monthly={monthly}
      usedBy={usedBy}
      keepAddress
      flushRef={flush}
      idRef={savedId}
      actions={
        usedBy.length ? null : (
          <>
            {error && (
              <span role="alert" className="err">
                {error}
              </span>
            )}
            <button type="button" className="btn-s" onClick={() => void remove()}>
              Delete
            </button>
          </>
        )
      }
    />
  )
}
