'use client'

// A date shown as plain text ("Dec 21", "None") that opens the date picker when you click it. The
// real date box sits invisibly on top, so it saves the moment a date is picked and works with the
// keyboard. Cleared in the picker, it saves "no date".
export function DateField({
  name,
  value,
  text,
  disabled,
  late,
  ariaLabel,
}: {
  name: string
  value: string | null
  text: string
  disabled?: boolean
  late?: boolean
  ariaLabel: string
}) {
  return (
    <span className={`pp-datef${disabled ? '' : ' pp-edit'}`}>
      <span className={`pp-dv${late ? ' pp-late' : ''}`}>{text}</span>
      {!disabled && (
        <input
          type="date"
          name={name}
          aria-label={ariaLabel}
          defaultValue={value ?? ''}
          onChange={(e) => e.currentTarget.form?.requestSubmit()}
          onClick={(e) => e.currentTarget.showPicker?.()}
        />
      )}
    </span>
  )
}
