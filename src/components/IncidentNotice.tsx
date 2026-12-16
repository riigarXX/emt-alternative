import { useId, useState } from 'react'
import { buzz, fmtPeriod } from '../lib/format'
import type { Incident } from '../lib/types'
import { Icon, I } from './Icon'

interface Props {
  incidents: Incident[]
  now: number
}

// Aviso compacto de incidencias bajo la cabecera de una parada; se despliega para ver el detalle.
export function IncidentNotice({ incidents, now }: Props) {
  const [open, setOpen] = useState(false)
  const listId = useId()
  if (!incidents.length) return null
  const n = incidents.length
  return (
    <div className={`incidents ${open ? 'open' : ''}`}>
      <button
        type="button"
        className="incidents-toggle"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        onClick={() => { buzz(); setOpen(!open) }}
      >
        <Icon d={I.warn} size={16} />
        <span className="incidents-count">{n === 1 ? '1 incidencia' : `${n} incidencias`}</span>
        <span className="incidents-first">{incidents[0].title}</span>
        <Icon d={I.chevron} size={16} />
      </button>
      {open && (
        <ul className="incidents-list" id={listId}>
          {incidents.map((inc) => {
            const period = fmtPeriod(inc.from, inc.to, now)
            return (
              <li key={inc.id} className="incident">
                <h4 className="incident-title">{inc.title}</h4>
                {inc.lines.length > 0 && (
                  <p className="incident-lines">{inc.lines.length === 1 ? 'Línea' : 'Líneas'} {inc.lines.join(', ')}</p>
                )}
                {inc.description && <p className="incident-desc">{inc.description}</p>}
                {period && <p className="incident-dates">{period[0].toUpperCase() + period.slice(1)}</p>}
                {inc.url && (
                  <a className="incident-link" href={inc.url} target="_blank" rel="noopener noreferrer">
                    Más información
                  </a>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
