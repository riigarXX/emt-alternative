import { useId, useState } from 'react'
import { ALERT_MINUTES, DEFAULT_ALERT_MINUTES, needsIosInstall, notificationPermission } from '../lib/alerts'
import { buzz } from '../lib/format'
import { pushAvailable } from '../lib/push'
import type { LineArrivals, Stop } from '../lib/types'
import { LineChip } from './LineChip'
import type { StopTools } from './StopView'

interface Props {
  stop: Stop
  live: LineArrivals | undefined
  tools: StopTools
  onClose: () => void
  // favoritos con líneas elegidas: se ofrecen esas y el resto queda tras "Otras líneas"
  onlyLines?: string[]
  inCard?: boolean
}

function noteText(pushActive: boolean): string {
  if (pushActive) return 'Aviso en segundo plano: llegará aunque cierres la app.'
  if (needsIosInstall()) {
    return 'En iPhone, las notificaciones solo funcionan con la app instalada: Compartir → Añadir a pantalla de inicio, y abrirla desde el icono.'
  }
  const permission = notificationPermission()
  if (permission === 'unsupported') return 'Este navegador no permite notificaciones: el aviso solo funciona con la app abierta.'
  if (permission === 'denied') {
    return 'Las notificaciones están bloqueadas: el aviso solo funciona con la app abierta. Para activarlas, ve a Ajustes del sistema → Notificaciones y permítelas para esta app o el navegador.'
  }
  if (!pushAvailable()) return 'Este aviso solo funciona con la app abierta.'
  return permission === 'granted'
    ? 'El aviso llegará en segundo plano aunque cierres la app.'
    : 'Al activarlo se te pedirá permiso para las notificaciones: así el aviso llegará aunque cierres la app.'
}

/* ---------- Selector del aviso de llegada (línea + minutos) ---------- */
export function AlertPicker({ stop, live, tools, onClose, onlyLines, inCard }: Props) {
  const alert = tools.alert?.stopId === stop.id ? tools.alert : null
  const [minutes, setMinutes] = useState(alert?.minutes ?? DEFAULT_ALERT_MINUTES)
  const [picked, setPicked] = useState<string | null>(null)
  const [showOthers, setShowOthers] = useState(false)
  const lineLabel = useId()
  const minutesLabel = useId()

  // las líneas con buses en camino primero (por orden de llegada); si aún no hay datos, las del listado
  const liveLines = live ? Object.keys(live).sort((a, b) => live[a][0].eta - live[b][0].eta) : []
  const all = [...new Set([...liveLines, ...stop.lines])]
  const chosen = onlyLines?.length ? all.filter((l) => onlyLines.includes(l)) : all
  const preferred = chosen.length ? chosen : all
  // si el aviso activo es de una línea no elegida, se muestran todas para que se vea marcada
  const others = preferred === all ? [] : all.filter((l) => !preferred.includes(l))
  const alertInOthers = Boolean(alert && others.includes(alert.line))
  const expanded = showOthers || alertInOthers
  const lines = expanded ? [...preferred, ...others] : preferred
  // preferred va ordenada por llegada: su primera es la del bus más próximo (o la única elegida)
  const fallback = alert && all.includes(alert.line) ? alert.line : preferred[0] ?? null
  const selected = picked && lines.includes(picked) ? picked : fallback
  const Heading = inCard ? 'h4' : 'h2'

  const activate = () => {
    if (!selected) return
    // setAlert pide el permiso de notificaciones de forma síncrona: debe seguir dentro de este toque
    tools.setAlert(stop, selected, minutes)
    onClose()
  }

  return (
    <section className={`alert-picker ${inCard ? 'in-card' : ''}`} aria-label="Aviso de llegada">
      <Heading id={lineLabel}>Línea</Heading>
      {lines.length ? (
        <div className="alert-lines" role="group" aria-labelledby={lineLabel}>
          {lines.map((line) => {
            const on = selected === line
            return (
              <button
                key={line}
                className={`alert-line ${on ? 'on' : ''}`}
                aria-pressed={on}
                aria-label={`Línea ${line}`}
                onClick={() => { buzz(); setPicked(line) }}
              >
                <LineChip line={line} />
              </button>
            )
          })}
        </div>
      ) : (
        <p className="muted">Aún no hay líneas para elegir.</p>
      )}
      {others.length > 0 && !alertInOthers && (
        <button className="lines-toggle alert-others" aria-expanded={expanded} onClick={() => { buzz(); setShowOthers(!showOthers) }}>
          {expanded ? 'Solo mis líneas' : `Otras líneas (${others.length})`}
        </button>
      )}
      <Heading id={minutesLabel}>Avisar cuando falten</Heading>
      <div className="alert-minutes" role="group" aria-labelledby={minutesLabel}>
        {ALERT_MINUTES.map((m) => (
          <button key={m} className={m === minutes ? 'on' : ''} aria-pressed={m === minutes} onClick={() => { buzz(); setMinutes(m) }}>
            {m} min
          </button>
        ))}
      </div>
      <button className="primary alert-submit" disabled={!selected} onClick={activate}>
        {alert ? 'Actualizar aviso' : 'Activar aviso'}
      </button>
      {alert && (
        <p className="alert-active" role="status">
          <span>Aviso activo: línea {alert.line} a {alert.minutes} min o menos</span>
          <button onClick={() => { buzz(); tools.cancelAlert() }}>Cancelar aviso</button>
        </p>
      )}
      <p className="alert-note muted">{noteText(Boolean(alert?.push))}</p>
    </section>
  )
}
