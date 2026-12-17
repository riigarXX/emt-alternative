import { useState } from 'react'
import { useArrivals } from '../hooks/useArrivals'
import { buzz } from '../lib/format'
import type { ScheduleInput } from '../lib/push'
import type { ArrivalAlert, RouteParams, Schedule, Stop } from '../lib/types'
import { AlertPicker } from './AlertPicker'
import { Icon, I } from './Icon'
import { LiveStatus } from './LiveStatus'
import { StopCard } from './StopCard'

// Avisos programados de este dispositivo (ver hooks/useSchedules.ts).
export interface ScheduleTools {
  items: Schedule[]
  // rechaza con un mensaje para el usuario; llamar dentro del toque (puede pedir permiso)
  save: (input: ScheduleInput) => Promise<void>
  remove: (s: Schedule) => void
}

// Acciones de la parada que viven en App (avisos de llegada y compartir, que usan el toast).
export interface StopTools {
  alert: ArrivalAlert | null
  setAlert: (stop: Stop, line: string, minutes: number) => void
  cancelAlert: () => void
  schedules: ScheduleTools
  share: (stop: Stop) => void
  directions?: (stop: Stop) => void // abre la pestaña Ir con la parada como destino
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
  const scheduled = tools.schedules.items.some((s) => s.stopId === stop.id)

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
              className={`icon-btn act-bell ${alert || picking ? 'on' : ''} ${scheduled ? 'has-schedule' : ''}`}
              aria-label={scheduled ? 'Avísame cuando llegue (tiene avisos programados)' : 'Avísame cuando llegue'}
              aria-expanded={picking}
              onClick={() => { buzz(); setPicking(!picking) }}
            >
              <Icon d={I.bell} size={20} fill={Boolean(alert)} />
              {scheduled && <span className="bell-badge" aria-hidden="true" />}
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
        {picking && <AlertPicker stop={stop} live={data[stop.id]?.lines} tools={tools} onClose={() => setPicking(false)} />}
        <StopCard stop={stop} state={data[stop.id]} now={now} onOpenRoute={onOpenRoute} />
        {tools.directions && (
          <button type="button" className="first-steps-alt stop-directions" onClick={() => { buzz(); tools.directions?.(stop) }}>
            <Icon d={I.route} size={18} /> Cómo llegar aquí
          </button>
        )}
      </main>
    </>
  )
}
