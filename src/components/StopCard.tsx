import { buzz, fmtDist, fmtEta, ago } from '../lib/format'
import { liveEta, MAX_EXTRAPOLATE_MS, NO_ETA } from '../lib/logic'
import type { ArrivalState, RouteParams, Stop } from '../lib/types'
import { Icon, I } from './Icon'
import { LineChip } from './LineChip'

const MAX_BAR_SEC = 20 * 60

interface Props {
  stop: Stop
  state: ArrivalState | undefined
  now: number
  editing?: boolean
  onRemove?: () => void
  onOpenRoute: (r: RouteParams) => void
}

export function StopCard({ stop, state, now, editing, onRemove, onOpenRoute }: Props) {
  const loaded = state?.lines ? state : null
  const lines = loaded?.lines
  const keys = lines ? Object.keys(lines).sort((a, b) => lines[a][0].eta - lines[b][0].eta) : []
  const stale = Boolean(loaded && (loaded.error || now - loaded.t > MAX_EXTRAPOLATE_MS))
  return (
    <section className={`card ${editing ? 'editing' : ''} ${stale ? 'is-stale' : ''}`}>
      <div className="card-head">
        <div className="card-title">
          <span className="stopno"><Icon d={I.pin} size={13} sw={2.4} /> {stop.id}</span>
          <h3>{stop.name}</h3>
        </div>
        {editing && (
          <button className="del" aria-label={`Borrar ${stop.name}`} onClick={onRemove}>
            <Icon d={I.trash} size={20} />
          </button>
        )}
      </div>

      {!state && <div className="skeleton" />}
      {state?.error && !lines && <p className="err">No se pudo cargar: {state.error}</p>}
      {stale && loaded && (
        <p className="stale-note" role="status">
          {loaded.error ? `No se pudo actualizar. Datos de ${ago(loaded.t, now)}.` : `Datos de ${ago(loaded.t, now)}. Actualizando…`}
        </p>
      )}
      {lines && !keys.length && <p className="muted pad">Sin autobuses próximos en esta parada.</p>}

      {loaded && keys.map((line) => {
        const [a, b] = loaded.lines[line]
        const eta = liveEta(a.eta, loaded.t, now)
        const fa = fmtEta(eta)
        const fb = b && fmtEta(liveEta(b.eta, loaded.t, now))
        const pct = Number.isFinite(eta) && eta < NO_ETA ? Math.max(6, 100 - Math.min(100, (eta / MAX_BAR_SEC) * 100)) : 0
        return (
          <button key={line} className="arrival" onClick={() => { buzz(); onOpenRoute({ stop, line, bus: a, dest: a.dest, t: loaded.t }) }}>
            <LineChip line={line} />
            <span className="mid">
              <span className="dest">{a.dest || 'Destino'}</span>
              <span className="bar"><i className={fa.cls} style={{ width: `${pct}%` }} /></span>
              <span className="sub">{fmtDist(a.dist)}{fb ? ` · siguiente ${fb.num}${fb.unit ? ' ' + fb.unit : ''}` : ''}</span>
            </span>
            <span className={`eta ${fa.cls}`}>
              <b>{fa.num}</b>
              {fa.unit && <small>{fa.unit}</small>}
            </span>
            <Icon d={I.chevron} size={18} />
          </button>
        )
      })}
    </section>
  )
}
