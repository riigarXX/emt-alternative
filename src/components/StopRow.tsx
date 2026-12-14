import { fmtDist } from '../lib/format'
import type { Stop } from '../lib/types'
import { Icon, I } from './Icon'
import { LineChip } from './LineChip'

/* ---------- fila de parada (resultados y cercanas) ---------- */
export const StarButton = ({ fav, onClick }: { fav: boolean; onClick: () => void }) => (
  <button type="button" className={`star ${fav ? 'on' : ''}`} aria-label={fav ? 'Quitar de favoritos' : 'Añadir a favoritos'} onClick={onClick}>
    <Icon d={I.star} size={26} fill={fav} />
  </button>
)

export const StopNumber = ({ id }: { id: string }) => <span className="stopno"><Icon d={I.pin} size={13} sw={2.4} /> {id}</span>

export const StopLines = ({ lines = [] }: { lines?: string[] }) => (
  <span className="chips">
    {lines.slice(0, 9).map((l) => <LineChip key={l} line={l} small />)}
    {lines.length > 9 && <span className="more">+{lines.length - 9}</span>}
  </span>
)

interface StopRowProps {
  stop: Stop
  distance?: number | null
  fav: boolean
  onOpen: () => void
  onToggleFav: () => void
}

export function StopRow({ stop, distance, fav, onOpen, onToggleFav }: StopRowProps) {
  return (
    <div className="result">
      <button type="button" id={`result-${stop.id}`} className="info result-open" onClick={onOpen}>
        {distance == null ? (
          <StopNumber id={stop.id} />
        ) : (
          <span className="result-meta">
            <StopNumber id={stop.id} />
            <span className="distance">{fmtDist(distance)}</span>
          </span>
        )}
        <strong>{stop.name}</strong>
        <StopLines lines={stop.lines} />
      </button>
      <StarButton fav={fav} onClick={onToggleFav} />
    </div>
  )
}

export const StopsError = ({ message, onRetry }: { message: string; onRetry: () => void }) => (
  <div className="err" role="alert">
    No se pudieron cargar las paradas: {message}
    <button type="button" className="retry" onClick={onRetry}>Reintentar</button>
  </div>
)
