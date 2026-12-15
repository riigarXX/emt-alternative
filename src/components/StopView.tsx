import { useState } from 'react'
import { useArrivals } from '../hooks/useArrivals'
import { ALERT_MINUTES, DEFAULT_ALERT_MINUTES } from '../lib/alerts'
import { buzz } from '../lib/format'
import type { ArrivalAlert, RouteParams, Stop } from '../lib/types'
import { Icon, I } from './Icon'
import { LineChip } from './LineChip'
import { LiveStatus } from './LiveStatus'
import { StopCard } from './StopCard'

// Acciones de la parada que viven en App (aviso de llegada y compartir, que usan el toast).
export interface StopTools {
  alert: ArrivalAlert | null
  setAlert: (stop: Stop, line: string, minutes: number) => void
  cancelAlert: () => void
  share: (stop: Stop) => void
}

export interface StopViewProps {
  stop: Stop
  fav: boolean
  onToggleFav: () => void
  onBack: () => void
  onOpenRoute: (r: RouteParams) => void
  tools: StopTools
}

/* ---------- Parada (sin guardarla) ---------- */
export function StopView({ stop, fav, onToggleFav, onBack, onOpenRoute, tools }: StopViewProps) {
  const { data, busy, now, refresh } = useArrivals([stop])
  const alert = tools.alert?.stopId === stop.id ? tools.alert : null
  const [picking, setPicking] = useState(false)
  const [minutes, setMinutes] = useState(alert?.minutes ?? DEFAULT_ALERT_MINUTES)

  // las líneas con buses en camino primero (por orden de llegada); si aún no hay datos, las del listado
  const live = data[stop.id]?.lines
  const liveLines = live ? Object.keys(live).sort((a, b) => live[a][0].eta - live[b][0].eta) : []
  const alertLines = [...new Set([...liveLines, ...stop.lines])]

  return (
    <>
      <div className="navbar">
        <div className="navbar-side">
          <button autoFocus className="icon-btn" aria-label="Volver" onClick={() => { buzz(); onBack() }}>
            <Icon d={I.back} size={22} />
          </button>
        </div>
        <span className="navbar-title" aria-hidden="true">Tiempos</span>
        <div className="navbar-side end">
          <div className="hero-actions split">
            <button className={`icon-btn act-refresh ${busy ? 'spin' : ''}`} aria-label="Actualizar" onClick={() => { buzz(); refresh() }}>
              <Icon d={I.refresh} size={20} />
            </button>
            <button className="icon-btn act-share" aria-label="Compartir parada" onClick={() => { buzz(); tools.share(stop) }}>
              <Icon d={I.share} size={20} />
            </button>
            <button
              className={`icon-btn act-bell ${alert || picking ? 'on' : ''}`}
              aria-label="Avísame cuando llegue"
              aria-expanded={picking}
              onClick={() => { buzz(); setPicking(!picking) }}
            >
              <Icon d={I.bell} size={20} fill={Boolean(alert)} />
            </button>
            <button className={`icon-btn act-star ${fav ? 'on' : ''}`} aria-label={fav ? 'Quitar de favoritos' : 'Añadir a favoritos'} onClick={onToggleFav}>
              <Icon d={I.star} size={22} fill={fav} />
            </button>
          </div>
        </div>
      </div>
      <header className="hero">
        <h1>Tiempos</h1>
        <LiveStatus states={[data[stop.id]]} busy={busy} now={now} />
      </header>
      <main>
        {picking && (
          <section className="alert-picker" aria-label="Aviso de llegada">
            <h2>Avísame cuando esté a</h2>
            <div className="alert-minutes" role="group" aria-label="Minutos de antelación">
              {ALERT_MINUTES.map((m) => (
                <button key={m} className={m === minutes ? 'on' : ''} aria-pressed={m === minutes} onClick={() => { buzz(); setMinutes(m) }}>
                  {m} min
                </button>
              ))}
            </div>
            {alertLines.length ? (
              <div className="alert-lines" role="group" aria-label="Línea">
                {alertLines.map((line) => {
                  const on = alert?.line === line
                  return (
                    <button
                      key={line}
                      className={`alert-line ${on ? 'on' : ''}`}
                      aria-pressed={on}
                      aria-label={`Avisar de la línea ${line}`}
                      onClick={() => { tools.setAlert(stop, line, minutes); setPicking(false) }}
                    >
                      <LineChip line={line} />
                    </button>
                  )
                })}
              </div>
            ) : (
              <p className="muted">Aún no hay líneas para elegir.</p>
            )}
            {alert && (
              <p className="alert-active" role="status">
                <span>Aviso activo: línea {alert.line} a {alert.minutes} min o menos</span>
                <button onClick={() => { buzz(); tools.cancelAlert() }}>Cancelar aviso</button>
              </p>
            )}
            <p className="alert-note muted">Solo funciona con la app abierta.</p>
          </section>
        )}
        <StopCard stop={stop} state={data[stop.id]} now={now} onOpenRoute={onOpenRoute} />
      </main>
    </>
  )
}
