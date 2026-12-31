'use client'

import './board.css'
import './board.generated.css'
import './dropdown.css'

const stroke = { fill: 'none', stroke: 'currentColor', strokeLinecap: 'round', strokeLinejoin: 'round' } as const
const Tick = () => (
  <svg viewBox="0 0 24 24" width="14" height="14" strokeWidth="2.5" {...stroke} aria-hidden>
    <path d="M5 12l5 5 9-10" />
  </svg>
)

export type Option = { value: string; label: string; group?: string }

// One field. `multi` keeps the list open and shows checkboxes.
export function Dropdown({ title, shown, options, selected, multi, open, onOpen, onPick }: { title: string; shown: string; options: Option[]; selected: string[]; multi?: boolean; open: boolean; onOpen: () => void; onPick: (value: string) => void }) {
  return (
    <div className="grp">
      <div className="gl">{title}</div>
      <div className={`dd${open ? ' open' : ''}`}>
        <button type="button" className="ddb" aria-expanded={open} aria-label={`${title}: ${shown}`} onClick={onOpen}>
          <span>{shown}</span>
          <svg viewBox="0 0 24 24" width="12" height="12" strokeWidth="2.5" {...stroke} aria-hidden>
            <path d="M6 9l6 6 6-6" />
          </svg>
        </button>
        {open && (
          <div className="ddm" role="listbox" aria-multiselectable={multi}>
            {options.map((o, i) => {
              const on = selected.includes(o.value)
              return (
                <div key={o.value}>
                  {o.group && o.group !== options[i - 1]?.group && <div className="gh">{o.group}</div>}
                  <button type="button" role="option" aria-selected={on} className={`o${on ? ' on' : ''}`} onClick={() => onPick(o.value)}>
                    {multi && (
                      <span className="box">
                        <Tick />
                      </span>
                    )}
                    <span>{o.label}</span>
                    {!multi && (
                      <span className="tk">
                        <Tick />
                      </span>
                    )}
                  </button>
                </div>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}
