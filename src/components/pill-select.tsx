import type { ReactNode } from 'react'
import { AutoSubmitSelect } from '@/components/auto-submit'
import { Avatar, StatusPill } from '@/components/team-ui'

const Chevron = () => (
  <svg viewBox="0 0 24 24" width="14" height="14" fill="none" aria-hidden className="flex-none">
    <path d="M7 10l5 5 5-5" stroke="#6b7280" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
)

// A status shown as a pill that changes when you pick another one. Under the pill sits a real
// (invisible) select, so it works with the keyboard and without JavaScript, and saves on change.
export function PillSelect({
  name,
  value,
  options,
  color,
  label,
  disabled,
  light,
  ariaLabel,
}: {
  name: string
  value: string
  ariaLabel?: string
  options: { id: string; label: string }[]
  color: string | null | undefined
  label: string
  disabled?: boolean
  light?: boolean
}) {
  return (
    <span className="relative inline-flex items-center gap-1.5">
      <StatusPill color={color} label={label} light={light} />
      {!disabled && <Chevron />}
      <AutoSubmitSelect
        name={name}
        ariaLabel={ariaLabel}
        defaultValue={value}
        disabled={disabled}
        className={`absolute inset-0 h-full w-full opacity-0 ${disabled ? 'cursor-default' : 'cursor-pointer'}`}
      >
        {options.map((o) => (
          <option key={o.id} value={o.id}>
            {o.label}
          </option>
        ))}
      </AutoSubmitSelect>
    </span>
  )
}

// A person shown with their avatar that changes when you pick someone else.
export function PersonSelect({
  name,
  value,
  people,
  emptyLabel,
  disabled,
  ariaLabel,
}: {
  name: string
  ariaLabel?: string
  value: string | null
  people: { user_id: string; display_name: string }[]
  emptyLabel: string
  disabled?: boolean
}) {
  const current = people.find((p) => p.user_id === value)
  return (
    <span className="relative inline-flex items-center gap-2">
      {current ? <Avatar name={current.display_name} size={28} /> : <span className="h-7 w-7 rounded-full border border-dashed border-gray-300" />}
      <span className={`text-sm font-medium ${current ? 'text-gray-900' : 'text-gray-500'}`}>{current ? current.display_name : emptyLabel}</span>
      {!disabled && <Chevron />}
      <AutoSubmitSelect
        name={name}
        ariaLabel={ariaLabel}
        defaultValue={value ?? ''}
        disabled={disabled}
        className={`absolute inset-0 h-full w-full opacity-0 ${disabled ? 'cursor-default' : 'cursor-pointer'}`}
      >
        <option value="">{emptyLabel}</option>
        {people.map((p) => (
          <option key={p.user_id} value={p.user_id}>
            {p.display_name}
          </option>
        ))}
      </AutoSubmitSelect>
    </span>
  )
}

// A collapsible section with a plain title and a caret, no box around it.
export function Section({
  id,
  title,
  count,
  aside,
  defaultOpen = true,
  children,
}: {
  id: string
  title: string
  count?: string | number
  aside?: ReactNode
  defaultOpen?: boolean
  children: ReactNode
}) {
  return (
    <details id={id} open={defaultOpen} className="group scroll-mt-40 border-t border-[#f0ece0] pt-4">
      <summary className="flex cursor-pointer list-none items-center gap-2 py-1 [&::-webkit-details-marker]:hidden">
        <svg viewBox="0 0 24 24" width="14" height="14" fill="none" aria-hidden className="flex-none transition-transform group-open:rotate-90">
          <path d="M9 6l6 6-6 6" stroke="#6b7280" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        <span className="text-base font-semibold text-gray-900">{title}</span>
        {count !== undefined && <span className="text-sm text-gray-500">{count}</span>}
        {aside && <span className="ml-auto font-mono text-[11px] uppercase tracking-[.025em] text-gray-500">{aside}</span>}
      </summary>
      <div className="mt-3">{children}</div>
    </details>
  )
}
