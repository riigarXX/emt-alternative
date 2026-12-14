import { useArrivals } from '../hooks/useArrivals'
import { buzz } from '../lib/format'
import type { RouteParams, Stop } from '../lib/types'
import { Icon, I } from './Icon'
import { LiveStatus } from './LiveStatus'
import { StopCard } from './StopCard'

export interface StopViewProps {
  stop: Stop
  fav: boolean
  onToggleFav: () => void
  onBack: () => void
  onOpenRoute: (r: RouteParams) => void
}

/* ---------- Parada (sin guardarla) ---------- */
export function StopView({ stop, fav, onToggleFav, onBack, onOpenRoute }: StopViewProps) {
  const { data, busy, now, refresh } = useArrivals([stop])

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
          <div className="hero-actions">
            <button className={`icon-btn ${busy ? 'spin' : ''}`} aria-label="Actualizar" onClick={() => { buzz(); refresh() }}>
              <Icon d={I.refresh} size={20} />
            </button>
            <button className={`icon-btn ${fav ? 'on' : ''}`} aria-label={fav ? 'Quitar de favoritos' : 'Añadir a favoritos'} onClick={onToggleFav}>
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
        <StopCard stop={stop} state={data[stop.id]} now={now} onOpenRoute={onOpenRoute} />
      </main>
    </>
  )
}
