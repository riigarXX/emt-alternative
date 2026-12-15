import { useState } from 'react'
import { ALERT_MINUTES, DEFAULT_ALERT_MINUTES } from '../lib/alerts'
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

/* ---------- Selector del aviso de llegada (minutos + línea) ---------- */
export function AlertPicker({ stop, live, tools, onClose, onlyLines, inCard }: Props) {
  const alert = tools.alert?.stopId === stop.id ? tools.alert : null
  const [minutes, setMinutes] = useState(alert?.minutes ?? DEFAULT_ALERT_MINUTES)
  const [showOthers, setShowOthers] = useState(false)

  // las líneas con buses en camino primero (por orden de llegada); si aún no hay datos, las del listado
  const liveLines = live ? Object.keys(live).sort((a, b) => live[a][0].eta - live[b][0].eta) : []
  const all = [...new Set([...liveLines, ...stop.lines])]
  const preferred = onlyLines?.length ? all.filter((l) => onlyLines.includes(l)) : all
  // si el aviso activo es de una línea no elegida, se muestran todas para que se vea marcada
  const others = preferred === all ? [] : all.filter((l) => !preferred.includes(l))
  const expanded = showOthers || Boolean(alert && others.includes(alert.line))
  const lines = expanded ? [...preferred, ...others] : preferred
  const Heading = inCard ? 'h4' : 'h2'

  return (
    <section className={`alert-picker ${inCard ? 'in-card' : ''}`} aria-label="Aviso de llegada">
      <Heading>Avísame cuando esté a</Heading>
      <div className="alert-minutes" role="group" aria-label="Minutos de antelación">
        {ALERT_MINUTES.map((m) => (
          <button key={m} className={m === minutes ? 'on' : ''} aria-pressed={m === minutes} onClick={() => { buzz(); setMinutes(m) }}>
            {m} min
          </button>
        ))}
      </div>
      {lines.length ? (
        <div className="alert-lines" role="group" aria-label="Línea">
          {lines.map((line) => {
            const on = alert?.line === line
            return (
              <button
                key={line}
                className={`alert-line ${on ? 'on' : ''}`}
                aria-pressed={on}
                aria-label={`Avisar de la línea ${line}`}
                onClick={() => { tools.setAlert(stop, line, minutes); onClose() }}
              >
                <LineChip line={line} />
              </button>
            )
          })}
        </div>
      ) : (
        <p className="muted">Aún no hay líneas para elegir.</p>
      )}
      {others.length > 0 && !(alert && others.includes(alert.line)) && (
        <button className="lines-toggle alert-others" aria-expanded={expanded} onClick={() => { buzz(); setShowOthers(!showOthers) }}>
          {expanded ? 'Solo mis líneas' : `Otras líneas (${others.length})`}
        </button>
      )}
      {alert && (
        <p className="alert-active" role="status">
          <span>Aviso activo: línea {alert.line} a {alert.minutes} min o menos</span>
          <button onClick={() => { buzz(); tools.cancelAlert() }}>Cancelar aviso</button>
        </p>
      )}
      <p className="alert-note muted">
        {alert?.push
          ? 'Aviso en segundo plano: llegará aunque cierres la app.'
          : alert || !pushAvailable()
            ? 'Este aviso solo funciona con la app abierta. En iPhone, para recibirlo con la app cerrada, instálala en la pantalla de inicio (iOS 16.4 o posterior) y permite las notificaciones.'
            : 'Si permites las notificaciones, el aviso llegará en segundo plano aunque cierres la app.'}
      </p>
    </section>
  )
}
