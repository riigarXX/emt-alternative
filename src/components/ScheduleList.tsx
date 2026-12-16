import { buzz } from '../lib/format'
import { firedToday, formatSchedule, windowActive } from '../lib/schedules'
import type { Schedule } from '../lib/types'
import { Icon, I } from './Icon'
import { LineChip } from './LineChip'

interface Props {
  items: Schedule[]
  onRemove: (s: Schedule) => void
  // nombre con el que mostrar la parada (alias del favorito, si lo hay); sin él no se muestra
  stopLabel?: (s: Schedule) => string
}

function status(s: Schedule, now: Date): string {
  if (firedToday(s, now)) return 'Avisado hoy'
  return windowActive(s, now) ? 'Vigilando ahora' : ''
}

/* ---------- Lista de avisos programados, con borrar ---------- */
export function ScheduleList({ items, onRemove, stopLabel }: Props) {
  const now = new Date()
  return (
    <ul className="schedule-list">
      {items.map((s) => {
        const text = formatSchedule(s)
        const state = status(s, now)
        const where = stopLabel?.(s)
        return (
          <li key={s.id} className="schedule-item">
            <LineChip line={s.line} small />
            <div className="schedule-text">
              {where && <strong>{where}</strong>}
              <span>{text}</span>
              {state && <small className="schedule-state">{state}</small>}
            </div>
            <button
              className="icon-btn schedule-remove"
              aria-label={`Borrar aviso programado de la línea ${s.line}${where ? ` en ${where}` : ''}: ${text}`}
              onClick={() => { buzz(); onRemove(s) }}
            >
              <Icon d={I.trash} size={18} />
            </button>
          </li>
        )
      })}
    </ul>
  )
}
