'use client'

// A select or date box inside a form that saves as soon as it changes, so a status change is one
// click instead of "pick, then press Save". Without JavaScript the form's own Save button still works.

export function AutoSubmitSelect({
  name,
  defaultValue,
  className,
  disabled,
  children,
  ariaLabel,
}: {
  name: string
  defaultValue?: string
  className?: string
  disabled?: boolean
  children: React.ReactNode
  ariaLabel?: string
}) {
  return (
    <select
      name={name}
      aria-label={ariaLabel}
      defaultValue={defaultValue}
      disabled={disabled}
      className={className}
      onChange={(e) => e.currentTarget.form?.requestSubmit()}
    >
      {children}
    </select>
  )
}

export function AutoSubmitDate({
  name,
  defaultValue,
  className,
  disabled,
}: {
  name: string
  defaultValue?: string | null
  className?: string
  disabled?: boolean
}) {
  return (
    <input
      type="date"
      name={name}
      defaultValue={defaultValue ?? ''}
      disabled={disabled}
      className={className}
      onChange={(e) => e.currentTarget.form?.requestSubmit()}
    />
  )
}

// A checkbox that saves as soon as it is ticked or cleared. The form it sits in carries a
// `sync`-style field: ticked sends "on", cleared sends nothing.
export function AutoSubmitCheckbox({
  name,
  defaultChecked,
  disabled,
  label,
}: {
  name: string
  defaultChecked: boolean
  disabled?: boolean
  label: string
}) {
  return (
    <label className={`flex items-center gap-2 text-sm ${disabled ? 'text-gray-400' : 'text-gray-800'}`}>
      <input
        type="checkbox"
        name={name}
        defaultChecked={defaultChecked}
        disabled={disabled}
        onChange={(e) => e.currentTarget.form?.requestSubmit()}
        className="h-4 w-4 accent-[#1a1a1a]"
      />
      {label}
    </label>
  )
}
