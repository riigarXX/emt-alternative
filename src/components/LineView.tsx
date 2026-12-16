import { lazy, Suspense, useEffect, useMemo, useState } from 'react'
import { useArrivals } from '../hooks/useArrivals'
import { cachedLineStops, lineStops } from '../lib/api'
import { errorMessage } from '../lib/errors'
import { buzz, fmtDist, lineKind } from '../lib/format'
import { NEAR_LINE_M, nearestRouteStop } from '../lib/lines'
import type { GeoPos, LineDir, LineParams, LineViewMode, RouteParams, RouteStop, Stop } from '../lib/types'
import { Icon, I } from './Icon'
import { LineChip } from './LineChip'
import { MapBoundary } from './MapBoundary'
import { StopCard } from './StopCard'

const LineMap = lazy(() => import('./LineMap'))

const DIRS: LineDir[] = [1, 2]
const VIEWS: [LineViewMode, string, string][] = [['list', 'Paradas', I.list], ['map', 'Mapa', I.map]]

// null: cargando
type DirState = { stops: RouteStop[] } | { error: string } | null

const cachedDirs = (line: string): Record<LineDir, DirState> => {
  const at = (d: LineDir) => {
    const stops = cachedLineStops(line, d)
    return stops ? { stops } : null
  }
  return { 1: at(1), 2: at(2) }
}

const stopsOf = (s: DirState) => (s && 'stops' in s ? s.stops : null)

interface Props extends LineParams {
  byId: Map<string, Stop>
  userPos: GeoPos | null
  isFav: (id: string) => boolean
  onChange: (patch: Partial<Pick<LineParams, 'dir' | 'view'>>) => void
  onOpenStop: (s: Stop) => void
  onOpenRoute: (r: RouteParams) => void
  onBack: () => void
}

/* ---------- Línea: paradas de cada sentido ---------- */
export function LineView({ line, dir, view, byId, userPos, isFav, onChange, onOpenStop, onOpenRoute, onBack }: Props) {
  // al volver de una parada se pinta al instante lo ya descargado (así se recupera también el scroll)
  const [dirs, setDirs] = useState(() => cachedDirs(line))
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let alive = true
    for (const d of DIRS) {
      if (cachedLineStops(line, d)) continue
      setDirs((s) => ({ ...s, [d]: null }))
      lineStops(line, d)
        .then((stops) => alive && setDirs((s) => ({ ...s, [d]: { stops } })))
        .catch((e: unknown) => alive && setDirs((s) => ({ ...s, [d]: { error: errorMessage(e) } })))
    }
    return () => { alive = false }
  }, [line, attempt])

  const cur = dirs[dir]
  const stops = stopsOf(cur)
  const dirLabel = (d: LineDir) => stopsOf(dirs[d])?.at(-1)?.name || `Sentido ${d}`
  const main = stopsOf(dirs[1])?.length ? stopsOf(dirs[1]) : stopsOf(dirs[2])
  const ends = main?.length ? `${main[0].name} – ${main[main.length - 1].name}` : ''

  // Parada de referencia: la más cercana si ya hay posición (no se pide aquí) o, si no, la primera favorita.
  const ref = useMemo(() => {
    if (!stops?.length) return null
    if (userPos) {
      const near = nearestRouteStop(stops, userPos)
      if (near.idx >= 0 && near.dist <= NEAR_LINE_M) return { idx: near.idx, label: 'Más cercana', note: `Más cercana · ${fmtDist(near.dist)}` }
    }
    const fav = stops.findIndex((s) => isFav(s.id))
    return fav >= 0 ? { idx: fav, label: 'Tu favorita', note: 'Tu favorita' } : null
  }, [stops, userPos, isFav])

  const toStop = (s: RouteStop): Stop => byId.get(s.id) || { id: s.id, name: s.name, lines: [line], lat: s.pos?.lat, lon: s.pos?.lon }
  const refStop = ref && stops ? toStop(stops[ref.idx]) : null
  const { data, now } = useArrivals(refStop ? [refStop] : [])

  // una parada puede repetirse en líneas circulares: el foco al volver va a la primera
  const firstIdx = useMemo(() => {
    const m = new Map<string, number>()
    stops?.forEach((s, i) => { if (!m.has(s.id)) m.set(s.id, i) })
    return m
  }, [stops])

  return (
    <>
      <div className="navbar">
        <div className="navbar-side">
          <button autoFocus className="icon-btn" aria-label="Volver" onClick={() => { buzz(); onBack() }}>
            <Icon d={I.back} size={22} />
          </button>
        </div>
        <span className="navbar-title" aria-hidden="true">Línea {line}</span>
        <span className="navbar-side" />
      </div>
      <header className="hero line-hero">
        <h1 className="line-title"><span>Línea</span> <LineChip line={line} /></h1>
        {ends && <p className="line-ends">{ends}</p>}
        <div className="segmented line-dirs" role="group" aria-label="Sentido">
          {DIRS.map((d) => (
            <button key={d} type="button" className={dir === d ? 'on' : ''} aria-pressed={dir === d} onClick={() => { buzz(); onChange({ dir: d }) }}>
              <Icon d={I.chevron} size={16} /> <span>{dirLabel(d)}</span>
            </button>
          ))}
        </div>
      </header>
      <main className={`line-view kind-${lineKind(line)}`}>
        {cur && 'error' in cur && (
          <div className="err" role="alert">
            No se pudo cargar el recorrido: {cur.error}
            <button type="button" className="retry" onClick={() => { buzz(); setAttempt((a) => a + 1) }}>Reintentar</button>
          </div>
        )}
        {!cur && <div className="skeleton tall" />}
        {stops && !stops.length && <p className="hint-c">Este sentido no tiene paradas.</p>}

        {stops && stops.length > 0 && (
          <>
            {refStop && ref ? (
              <section className="line-live" aria-labelledby="line-live-title">
                <h2 id="line-live-title" className="section-title">Próximos {line} · {ref.label.toLowerCase()}</h2>
                <StopCard stop={refStop} state={data[refStop.id]} now={now} onlyLines={[line]} linesLabel={`la línea ${line}`} onOpenRoute={onOpenRoute} />
              </section>
            ) : (
              <p className="hint-c">Toca una parada para ver sus próximos autobuses.</p>
            )}

            <div className="sheet-toggle" role="group" aria-label="Cómo ver el recorrido">
              {VIEWS.map(([id, label, icon]) => (
                <button key={id} type="button" className={view === id ? 'on' : ''} aria-pressed={view === id} onClick={() => { buzz(); onChange({ view: id }) }}>
                  <Icon d={icon} size={18} /> {label}
                </button>
              ))}
            </div>

            {view === 'map' ? (
              <div className="live-map-wrap">
                <MapBoundary>
                  <Suspense fallback={<div className="skeleton tall map-loading" />}>
                    <LineMap stops={stops} line={line} refIdx={ref?.idx ?? -1} refLabel={ref?.label ?? ''} userPos={userPos} onOpenStop={(i) => onOpenStop(toStop(stops[i]))} />
                  </Suspense>
                </MapBoundary>
              </div>
            ) : (
              <ol className="route line-route" aria-label={`Paradas hacia ${dirLabel(dir)}`}>
                {stops.map((s, i) => {
                  const isRef = i === ref?.idx
                  const note = isRef ? ref?.note : isFav(s.id) ? 'Tu favorita' : ''
                  return (
                    <li key={`${s.id}-${i}`} className={isRef ? 'user' : ''}>
                      <span className="dot" />
                      <button type="button" id={firstIdx.get(s.id) === i ? `result-${s.id}` : undefined} className="route-stop" onClick={() => onOpenStop(toStop(s))}>
                        <span>{s.name}</span>
                        <small className="route-stop-no">Parada {s.id}</small>
                        {note && <em>{note}</em>}
                      </button>
                    </li>
                  )
                })}
              </ol>
            )}
          </>
        )}
      </main>
    </>
  )
}
