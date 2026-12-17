import { useState, type ReactNode } from 'react'
import { buzz, fmtDist, fmtEta, ago } from '../lib/format'
import { shownDist } from '../lib/busPosition'
import { incidentsFor } from '../lib/incidents'
import { liveEta, MAX_EXTRAPOLATE_MS, NO_ETA } from '../lib/logic'
import type { ArrivalState, RouteParams, Stop } from '../lib/types'
import { Icon, I } from './Icon'
import { IncidentNotice } from './IncidentNotice'
import { LineChip } from './LineChip'

const MAX_BAR_SEC = 20 * 60

interface Props {
  stop: Stop
  state: ArrivalState | undefined
  now: number
  editing?: boolean
  onRemove?: () => void
  onOpenRoute: (r: RouteParams) => void
  // favoritos: nombre propio, líneas a mostrar y el editor de ambos (en modo edición)
  alias?: string
  onlyLines?: string[]
  // nombre del filtro en los textos ("la línea 27"); por defecto, las líneas del favorito
  linesLabel?: string
  editor?: ReactNode
  // fuera del modo edición: botones junto al título y un panel desplegable bajo la cabecera
  actions?: ReactNode
  panel?: ReactNode
  // etiqueta bajo el título fuera del modo edición (p. ej. por qué se destaca un favorito)
  badge?: ReactNode
  // icono de aviso en las filas de las líneas con incidencias (en favoritos basta el aviso de la tarjeta)
  markAffectedLines?: boolean
}

export function StopCard({ stop, state, now, editing, onRemove, onOpenRoute, alias, onlyLines, linesLabel, editor, actions, panel, badge, markAffectedLines = true }: Props) {
  const [showAll, setShowAll] = useState(false)
  const loaded = state?.lines ? state : null
  const lines = loaded?.lines
  const allKeys = lines ? Object.keys(lines).sort((a, b) => lines[a][0].eta - lines[b][0].eta) : []
  const filtering = Boolean(onlyLines?.length) && !showAll
  const keys = filtering ? allKeys.filter((l) => onlyLines?.includes(l)) : allKeys
  const hidden = allKeys.length - keys.length
  const stopIncidents = incidentsFor(loaded?.incidents ?? [], [...stop.lines, ...allKeys])
  const incidents = filtering && onlyLines ? incidentsFor(stopIncidents, onlyLines) : stopIncidents
  const affected = new Set(markAffectedLines ? stopIncidents.flatMap((i) => i.lines) : [])
  const stale = Boolean(loaded && (loaded.error || now - loaded.t > MAX_EXTRAPOLATE_MS))
  return (
    <section className={`card ${editing ? 'editing' : ''} ${stale ? 'is-stale' : ''}`}>
      <div className="card-head">
        <div className="card-title">
          <span className="stopno"><Icon d={I.pin} size={13} sw={2.4} /> {stop.id}</span>
          <h3>{alias || stop.name}</h3>
          {alias && stop.name && <span className="card-subtitle">{stop.name}</span>}
          {!editing && badge}
        </div>
        {!editing && actions}
        {editing && (
          <button className="del" aria-label={`Borrar ${alias || stop.name}`} onClick={onRemove}>
            <Icon d={I.trash} size={20} />
          </button>
        )}
      </div>
      {editing ? editor : panel}
      {!editing && <IncidentNotice incidents={incidents} now={now} />}

      {!state && <div className="skeleton" />}
      {state?.error && !lines && <p className="err">No se pudo cargar: {state.error}</p>}
      {stale && loaded && (
        <p className="stale-note" role="status">
          {loaded.error ? `No se pudo actualizar. Datos de ${ago(loaded.t, now)}.` : `Datos de ${ago(loaded.t, now)}. Actualizando…`}
        </p>
      )}
      {lines && !keys.length && <p className="muted pad">{hidden ? `Sin autobuses próximos de ${linesLabel ?? 'tus líneas'}.` : 'Sin autobuses próximos en esta parada.'}</p>}

      {loaded && keys.map((line) => {
        const [a, b] = loaded.lines[line]
        const eta = liveEta(a.eta, loaded.t, now)
        const fa = fmtEta(eta)
        const fb = b && fmtEta(liveEta(b.eta, loaded.t, now))
        const pct = Number.isFinite(eta) && eta < NO_ETA ? Math.max(6, 100 - Math.min(100, (eta / MAX_BAR_SEC) * 100)) : 0
        return (
          <button key={line} className="arrival" onClick={() => { buzz(); onOpenRoute({ stop, line, bus: a, dest: a.dest, t: loaded.t }) }}>
            <LineChip line={line} />
            {affected.has(line) && (
              <span className="incident-mark" role="img" aria-label={`Incidencia en la línea ${line}`}>
                <Icon d={I.warn} size={14} sw={2.4} />
              </span>
            )}
            <span className="mid">
              <span className="dest">{a.dest || 'Destino'}</span>
              <span className="bar"><i className={fa.cls} style={{ width: `${pct}%` }} /></span>
              <span className="sub">{[fmtDist(shownDist(a)), fb ? `siguiente ${fb.num}${fb.unit ? ' ' + fb.unit : ''}` : ''].filter(Boolean).join(' · ')}</span>
            </span>
            <span className={`eta ${fa.cls}`}>
              <b key={fa.num}>{fa.num}</b>
              {fa.unit && <small>{fa.unit}</small>}
            </span>
            <Icon d={I.chevron} size={18} />
          </button>
        )
      })}
      {onlyLines?.length && (showAll || hidden > 0) ? (
        <button className="lines-toggle" aria-expanded={showAll} onClick={() => { buzz(); setShowAll(!showAll) }}>
          {showAll ? `Ver solo ${linesLabel ?? 'mis líneas'}` : `Ver todas (${hidden} más)`}
        </button>
      ) : null}
    </section>
  )
}
