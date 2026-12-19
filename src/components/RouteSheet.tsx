import { lazy, Suspense, useEffect, useMemo, useRef, useState, type TouchEvent } from 'react'
import { useTrackedBus } from '../hooks/useTrackedBus'
import { getRoute } from '../lib/api'
import { placeBus, positionReliable, type BusSource } from '../lib/busPosition'
import { errorMessage } from '../lib/errors'
import { ago, buzz, fmtDist, fmtEta, lineKind } from '../lib/format'
import type { RouteInfo, RouteParams } from '../lib/types'
import { Icon, I } from './Icon'
import { LineChip } from './LineChip'
import type { BusOnMap } from './LiveBusMap'
import { MapBoundary } from './MapBoundary'

const LiveBusMap = lazy(() => import('./LiveBusMap'))

type SheetView = 'map' | 'list'

// La EMT no da la hora de su GPS: no se puede decir su antigüedad, solo de dónde sale la posición.
const SOURCE_NOTE: Record<BusSource, string> = {
  gps: 'GPS',
  distance: 'Posición estimada por la EMT',
  stop: 'Posición aproximada',
}

const SOURCE_HINT: Record<BusSource, string> = {
  gps: 'Posición según el GPS del autobús.',
  distance: 'Posición estimada según la distancia del bus a la parada.',
  stop: 'Posición aproximada según la distancia del bus a la parada.',
}

// Distancia sin sentido para un bus en marcha (positionReliable): el tiempo vale, la posición no.
const UNRELIABLE_NOTE = 'Posición no fiable: puede estar esperando en cabecera'

const VIEWS: [SheetView, string, string][] = [['map', 'Mapa', I.map], ['list', 'Paradas', I.list]]

/* ---------- Recorrido ---------- */
interface RouteSheetProps extends RouteParams {
  onClose: () => void
  onCountdown: (p: RouteParams) => void // abre la cuenta atrás a pantalla completa de este bus
  covered?: boolean // la cuenta atrás está encima: deja de pedir tiempos mientras tanto
  flatBus?: boolean // ajuste de la cuenta: bus plano en vez de 3D
}

export function RouteSheet({ stop, line, bus, dest, t, onClose, onCountdown, covered = false, flatBus = false }: RouteSheetProps) {
  const [route, setRoute] = useState<RouteInfo | null>(null)
  const [err, setErr] = useState('')
  const [dy, setDy] = useState(0)
  const startY = useRef<number | null>(null)
  const scrolled = useRef(false)
  // sin elección del usuario, se abre en el mapa en cuanto hay una posición que enseñar
  const [view, setView] = useState<SheetView | null>(() => (bus.pos ? 'map' : null))

  // la hoja se abre con la foto de un bus; después sigue a ese mismo bus en los refrescos
  const { current, since, now, gone, stale, eta: left } = useTrackedBus({ stop, line, bus, t }, covered)
  const dist = gone ? NaN : current.dist
  const eta = gone ? NaN : current.eta
  const reliable = gone || positionReliable(current)

  // el GPS de la EMT suele ir por detrás de su tiempo y distancia: se pinta solo si cuadra con ellos;
  // si no, el punto del recorrido a esa distancia. Entre refrescos avanza al ritmo de la cuenta atrás.
  const gpsPos = gone ? null : current.pos
  const gpsLat = gpsPos?.lat
  const gpsLon = gpsPos?.lon
  // el recorrido (paradas y sentido) se pide una vez; con cada refresco solo se vuelve a situar el bus en él
  const fix = useMemo(() => {
    if (!route) return null
    const gps = gpsLat !== undefined && gpsLon !== undefined ? { lat: gpsLat, lon: gpsLon } : null
    return placeBus(route.stops, route.userIdx, { dist, eta, gps, t: since, reliable }, now)
  }, [route, dist, eta, gpsLat, gpsLon, since, now, reliable])
  const busIdx = fix ? fix.idx : -1
  const r = useMemo(() => (route ? { ...route, busIdx } : null), [route, busIdx])
  const busOnMap: BusOnMap | null = fix
    ? { pos: fix.pos, idx: fix.idx, estimated: !reliable || fix.source !== 'gps' }
    : null
  const hasPos = busOnMap !== null
  const mode: SheetView = view ?? 'list'

  useEffect(() => {
    if (view === null && hasPos) setView('map')
  }, [view, hasPos])

  // el sentido se decide con la foto del bus con la que se abre la hoja (GPS, destino y distancia)
  const hintLat = bus.pos?.lat
  const hintLon = bus.pos?.lon
  // una distancia en duda podría elegir mal el sentido
  const hintDist = positionReliable(bus) ? bus.dist : undefined
  const hintDest = bus.dest || dest
  useEffect(() => {
    let alive = true
    const pos = hintLat !== undefined && hintLon !== undefined ? { lat: hintLat, lon: hintLon } : null
    getRoute(line, stop.id, { dist: hintDist, pos, dest: hintDest })
      .then((x) => { if (alive) { setRoute(x); setErr('') } })
      .catch((e: unknown) => alive && setErr(errorMessage(e)))
    return () => { alive = false }
  }, [line, stop.id, hintLat, hintLon, hintDist, hintDest])

  useEffect(() => {
    if (!r || mode !== 'list' || scrolled.current) return
    scrolled.current = true
    document.getElementById('bus-marker')?.scrollIntoView({ block: 'center', behavior: 'smooth' })
  }, [r, mode])

  useEffect(() => {
    document.body.style.overflow = 'hidden'
    return () => { document.body.style.overflow = '' }
  }, [])

  // deslizar hacia abajo desde la cabecera cierra la hoja
  const down = (e: TouchEvent) => { startY.current = e.touches[0].clientY }
  const move = (e: TouchEvent) => {
    const y0 = startY.current
    if (y0 != null) setDy(Math.max(0, e.touches[0].clientY - y0))
  }
  const up = () => {
    // al cerrar no se recoloca: la hoja se desmonta cuando el historial retrocede
    if (dy > 110) onClose()
    else setDy(0)
    startY.current = null
  }

  const f = fmtEta(left)
  const from = r ? Math.max(0, (r.busIdx >= 0 ? r.busIdx : r.userIdx) - 2) : 0
  const to = r ? Math.min(r.stops.length, r.userIdx + 7) : 0
  const mapNote = !reliable
    ? UNRELIABLE_NOTE
    : fix
      ? SOURCE_NOTE[fix.source]
      : r && !gone
        ? 'Sin posición del autobús'
        : ''

  return (
    <div className={`sheet-bg ${covered ? 'is-covered' : ''}`} onClick={onClose} style={{ opacity: 1 - dy / 600 }}>
      <div className={`sheet kind-${lineKind(line)}`} onClick={(e) => e.stopPropagation()} style={{ transform: dy ? `translateY(${dy}px)` : undefined, transition: dy ? 'none' : undefined }}>
        <div className="sheet-top" onTouchStart={down} onTouchMove={move} onTouchEnd={up}>
          <div className="grab" />
          <div className="sheet-head">
            <LineChip line={line} />
            <div>
              <strong>{dest || 'Recorrido'}</strong>
              <small>Parada {stop.id} · {stop.name}</small>
            </div>
            <button className="icon-btn light" aria-label="Cerrar" onClick={onClose}><Icon d={I.close} size={20} /></button>
          </div>
        </div>

        <div className="sheet-body">
          <div className={`sheet-eta ${stale ? 'is-stale' : ''}`}>
            <span className={`eta big ${f.cls}`}><b key={f.num}>{f.num}</b>{f.unit && <small>{f.unit}</small>}</span>
            <span className="eta-info">
              {reliable && <strong>{fmtDist(dist)}</strong>}
              <small>{reliable ? 'hasta tu parada' : 'Distancia no disponible'}{bus.bus ? ` · bus ${bus.bus}` : ''}</small>
            </span>
            {!gone && (
              <button
                type="button"
                className="icon-btn light sheet-eta-full"
                aria-label="Pantalla completa"
                title="Pantalla completa"
                onClick={() => { buzz(); onCountdown({ stop, line, bus: current, dest, t: since }) }}
              >
                <Icon d={I.expand} size={20} />
              </button>
            )}
          </div>
          {stale && <p className="stale-note" role="status">Datos de {ago(since, now)}.</p>}
          {gone && <p className="stale-note" role="status">Este autobús ya no figura entre los próximos de la parada.</p>}

          <div className="sheet-toggle" role="group" aria-label="Cómo ver el recorrido">
            {VIEWS.map(([id, label, icon]) => (
              <button key={id} type="button" className={mode === id ? 'on' : ''} aria-pressed={mode === id} onClick={() => { buzz(); setView(id) }}>
                <Icon d={icon} size={18} /> {label}
              </button>
            ))}
          </div>

          {err && <p className="err">{err}</p>}
          {mode === 'map' ? (
            <div className="live-map-wrap">
              <MapBoundary>
                <Suspense fallback={<div className="skeleton tall map-loading" />}>
                  <LiveBusMap route={r} from={from} to={to} line={line} bus={busOnMap} note={mapNote} uncertain={!reliable} flat={flatBus} />
                </Suspense>
              </MapBoundary>
            </div>
          ) : (
            <>
              {!r && !err && <div className="skeleton tall" />}
              {r && (
                <ol className="route">
                  {r.stops.slice(from, to).map((s, i) => {
                    const idx = from + i
                    const passed = idx <= r.busIdx
                    const isUser = idx === r.userIdx
                    const isBus = idx === r.busIdx
                    return (
                      <li key={s.id + idx} className={`${passed ? 'passed' : ''} ${isUser ? 'user' : ''}`}>
                        <span className="dot" />
                        <div>
                          <span>{s.name}</span>
                          {isUser && <em>Tu parada</em>}
                        </div>
                        {isBus && <span id="bus-marker" className="busmark"><Icon d={I.bus} size={15} /> Bus aquí</span>}
                      </li>
                    )
                  })}
                </ol>
              )}
              {r && !reliable && <p className="hint-c dark">{UNRELIABLE_NOTE}.</p>}
              {r && reliable && r.busIdx >= 0 && fix && (
                <p className="hint-c dark">{SOURCE_HINT[fix.source]}</p>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  )
}
