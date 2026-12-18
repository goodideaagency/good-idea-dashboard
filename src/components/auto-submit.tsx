'use client'

// A select or date box inside a form that saves as soon as it changes, so a status change is one
// click instead of "pick, then press Save". Without JavaScript the form's own Save button still works.

export function AutoSubmitSelect({
  name,
  defaultValue,
  className,
  disabled,
  children,
}: {
  name: string
  defaultValue?: string
  className?: string
  disabled?: boolean
  children: React.ReactNode
}) {
  return (
    <select
      name={name}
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
