// Pestaña Ir: planificador "Cómo llegar" de A a B solo con bus EMT (ver lib/planner.ts).
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { geoGranted, type Geolocation } from '../hooks/useGeolocation'
import { useLocalStorage } from '../hooks/useLocalStorage'
import { useStops } from '../hooks/useStops'
import { getArrivals, getStops, lineStops } from '../lib/api'
import { errorMessage } from '../lib/errors'
import { buzz, fmtDist } from '../lib/format'
import { addTripRecent, endKey, parseTripRecents, stopEnd, type FixedEnd, type TripEnd } from '../lib/places'
import { ESTIMATED_WAIT_MIN, planTrip, WALK_RADIUS_MAX_M, type BusStep, type Itinerary, type PlanPhase, type PlanPlace, type PlanResult } from '../lib/planner'
import type { RouteParams, Stop } from '../lib/types'
import { Icon, I } from './Icon'
import { LineChip } from './LineChip'
import { MapBoundary } from './MapBoundary'
import { endLabel, PlaceField } from './PlaceField'
import { StopView, type StopTools } from './StopView'

const TripMap = lazy(() => import('./TripMap'))

// Origen y destino elegidos: viven en App para sobrevivir a cambiar de pestaña.
export interface TripMemory {
  origin: TripEnd
  dest: TripEnd | null
  handled?: number // última petición de "Cómo llegar aquí" ya aplicada
}

// Parada que llega desde "Cómo llegar aquí"; `n` cambia en cada petición aunque sea la misma parada.
export interface TripRequest {
  stop: Stop
  n: number
}

type PlanState =
  | { status: 'idle' }
  | { status: 'locating' }
  | { status: 'loading'; phase: PlanPhase }
  | { status: 'done'; result: PlanResult; at: number; originIsMe: boolean }
  | { status: 'error'; message: string }

const PHASES: Record<PlanPhase, string> = {
  stops: 'Buscando paradas cercanas…',
  routes: 'Calculando rutas…',
  live: 'Consultando tiempos en vivo…',
}

const NONE: Record<Extract<PlanResult, { kind: 'none' }>['reason'], string> = {
  outside: 'Ese punto queda fuera de la red de la EMT: solo calculamos rutas en autobús dentro de Madrid.',
  origin: `No hay paradas de la EMT a menos de ${WALK_RADIUS_MAX_M} m del origen.`,
  destination: `No hay paradas de la EMT a menos de ${WALK_RADIUS_MAX_M} m del destino.`,
  routes: 'No hemos encontrado ninguna ruta en autobús EMT con como mucho un transbordo. Prueba con un punto cercano.',
}

const clock = (ms: number) => new Date(ms).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })
const mins = (m: number) => Math.max(1, Math.round(m))
const walkMinutes = (it: Itinerary) => it.steps.reduce((t, s) => t + (s.type === 'walk' ? s.min : 0), 0)

interface Props {
  open: Stop | undefined
  onOpenStop: (s: Stop) => void
  onBack: () => void
  geo: Geolocation
  memory: TripMemory
  request: TripRequest | null
  isFav: (id: string) => boolean
  toggleFav: (s: Stop) => void
  onOpenRoute: (r: RouteParams) => void
  tools: StopTools
}

export function Go({ open, onOpenStop, onBack, geo, memory, request, isFav, toggleFav, onOpenRoute, tools }: Props) {
  const [origin, setOrigin] = useState<TripEnd>(memory.origin)
  const [dest, setDest] = useState<TripEnd | null>(memory.dest)
  const [state, setState] = useState<PlanState>({ status: 'idle' })
  const [expanded, setExpanded] = useState<string | null>(null)
  const [mapFor, setMapFor] = useState<string | null>(null)
  const [stored, setStored] = useLocalStorage<FixedEnd[]>('bus.tripRecents', [])
  const recents = useMemo(() => parseTripRecents(stored), [stored])
  const { stops } = useStops()
  const gen = useRef(0)

  useEffect(() => {
    memory.origin = origin
    memory.dest = dest
  }, [origin, dest])

  const chooseDest = (e: TripEnd) => {
    setDest(e)
    if (e.kind !== 'me') setStored((r) => addTripRecent(parseTripRecents(r), e))
  }

  // "Cómo llegar aquí" desde una parada: los favoritos no guardan coordenadas, se buscan en el listado
  useEffect(() => {
    if (!request || memory.handled === request.n) return
    let alive = true
    const direct = stopEnd(request.stop)
    const found = direct
      ? Promise.resolve(direct)
      : getStops().then((list) => {
          const s = list.find((x) => x.id === request.stop.id)
          return s ? stopEnd(s) : null
        })
    found
      .then((end) => {
        if (!alive) return
        memory.handled = request.n
        if (end) chooseDest(end)
        else setState({ status: 'error', message: 'No sabemos dónde está esa parada.' })
      })
      .catch((e: unknown) => alive && setState({ status: 'error', message: errorMessage(e) }))
    return () => { alive = false }
  }, [request?.n])

  const run = async () => {
    if (!dest) return
    const n = ++gen.current
    const current = () => n === gen.current
    setExpanded(null)
    setMapFor(null)
    try {
      const resolve = async (e: TripEnd, label: string): Promise<PlanPlace | null> => {
        if (e.kind !== 'me') return { label: e.label, lat: e.lat, lon: e.lon, stopId: e.kind === 'stop' ? e.id : undefined }
        setState({ status: 'locating' })
        const pos = await geo.request()
        return pos ? { label, lat: pos.lat, lon: pos.lon } : null
      }
      const from = await resolve(origin, 'Tu ubicación')
      const to = await resolve(dest, 'Tu ubicación')
      if (!current()) return
      if (!from || !to) {
        setState({ status: 'error', message: 'No se pudo obtener tu ubicación. Revisa el permiso de localización o elige otro punto.' })
        return
      }
      setState({ status: 'loading', phase: 'stops' })
      const list = await getStops()
      const result = await planTrip(from, to, {
        stops: list,
        lineStops,
        arrivals: getArrivals,
        onPhase: (phase) => { if (current()) setState({ status: 'loading', phase }) },
      })
      if (!current()) return
      setState({ status: 'done', result, at: Date.now(), originIsMe: origin.kind === 'me' })
      if (result.kind === 'ok') setExpanded(result.itineraries[0]?.key ?? null)
    } catch (e) {
      if (current()) setState({ status: 'error', message: errorMessage(e) })
    }
  }
  const runRef = useRef(run)
  runRef.current = run

  // Con los dos extremos elegidos se calcula solo, salvo que haga falta pedir permiso de ubicación:
  // eso solo ocurre al pulsar el botón.
  const ends = `${endKey(origin)}|${dest ? endKey(dest) : ''}`
  useEffect(() => {
    if (!dest) return
    let alive = true
    const needsGps = origin.kind === 'me' || dest.kind === 'me'
    ;(needsGps && geo.status !== 'ok' ? geoGranted() : Promise.resolve(true)).then((ok) => {
      if (alive && ok) void runRef.current()
    })
    return () => { alive = false }
  }, [ends])

  const swap = () => {
    if (!dest) return
    buzz()
    setOrigin(dest)
    setDest(origin)
  }

  if (open) {
    return <StopView stop={open} fav={isFav(open.id)} onToggleFav={() => toggleFav(open)} onBack={onBack} onOpenRoute={onOpenRoute} tools={tools} />
  }

  const busy = state.status === 'locating' || state.status === 'loading'
  const result = state.status === 'done' ? state.result : null

  return (
    <>
      <div className="navbar">
        <span className="navbar-side" />
        <span className="navbar-title" aria-hidden="true">Cómo llegar</span>
        <span className="navbar-side" />
      </div>
      <header className="hero">
        <h1>Cómo llegar</h1>
        <div className="trip-form">
          <PlaceField id="trip-from" label="Origen" value={origin} onChange={setOrigin} allowMe stops={stops} recents={recents} placeholder="Dirección, lugar o parada" />
          <button type="button" className="icon-btn trip-swap" aria-label="Intercambiar origen y destino" disabled={!dest} onClick={swap}>
            <Icon d={I.swap} size={20} />
          </button>
          <PlaceField id="trip-to" label="Destino" value={dest} onChange={chooseDest} allowMe={false} stops={stops} recents={recents} placeholder="¿Adónde vas?" />
          <button type="button" className="primary trip-go" disabled={!dest || busy} onClick={() => { buzz(); void run() }}>
            {result ? 'Actualizar rutas' : 'Ver rutas'}
          </button>
        </div>
      </header>
      <main className="trip">
        <div role="status" aria-live="polite">
          {state.status === 'locating' && <p className="hint-c">Buscando tu ubicación…</p>}
          {state.status === 'loading' && (
            <div className="trip-progress">
              <ol className="trip-phases" aria-label="Progreso">
                {(Object.keys(PHASES) as PlanPhase[]).map((p, i, all) => {
                  const cur = all.indexOf(state.phase)
                  return (
                    <li key={p} className={i < cur ? 'done' : i === cur ? 'on' : ''} aria-current={i === cur ? 'step' : undefined}>
                      {PHASES[p]}
                    </li>
                  )
                })}
              </ol>
              <div className="skeleton tall" />
            </div>
          )}
          {result?.kind === 'ok' && (
            <p className="hint-c trip-count">
              {result.itineraries.length === 1 ? '1 ruta' : `${result.itineraries.length} rutas`} · calculadas a las {clock(state.status === 'done' ? state.at : 0)}
            </p>
          )}
        </div>

        {!dest && state.status === 'idle' && (
          <div className="empty small">
            <p>Elige un destino: una dirección, un lugar o una parada. Calculamos rutas en autobús EMT, directas o con un transbordo, con los tiempos en vivo.</p>
          </div>
        )}

        {state.status === 'error' && (
          <div className="err" role="alert">
            No se pudo calcular la ruta: {state.message}
            <button type="button" className="retry" onClick={() => { buzz(); void run() }}>Reintentar</button>
          </div>
        )}

        {result?.kind === 'none' && (
          <div className="empty small trip-none">
            <p>{NONE[result.reason]}</p>
          </div>
        )}

        {result?.kind === 'walk' && (
          <div className="empty small trip-walk-only">
            <p>
              Está a {fmtDist(result.walk.dist)} ({mins(result.walk.min)} min andando): mejor ve a pie.
            </p>
          </div>
        )}

        {result?.kind === 'ok' &&
          result.itineraries.map((it) => (
            <TripCard
              key={it.key}
              it={it}
              originIsMe={state.status === 'done' && state.originIsMe}
              expanded={expanded === it.key}
              onToggle={() => { buzz(); setExpanded(expanded === it.key ? null : it.key) }}
              showMap={mapFor === it.key}
              onToggleMap={() => { buzz(); setMapFor(mapFor === it.key ? null : it.key) }}
              onOpenStop={onOpenStop}
              destLabel={endLabel(dest)}
            />
          ))}

        {result?.kind === 'ok' && result.itineraries.some((it) => !it.live) && (
          <p className="hint-c trip-note">
            “Sin tiempo en vivo”: la EMT no da todavía el paso del autobús; contamos {ESTIMATED_WAIT_MIN} min de espera.
          </p>
        )}
      </main>
    </>
  )
}

interface CardProps {
  it: Itinerary
  originIsMe: boolean
  expanded: boolean
  onToggle: () => void
  showMap: boolean
  onToggleMap: () => void
  onOpenStop: (s: Stop) => void
  destLabel: string
}

function TripCard({ it, originIsMe, expanded, onToggle, showMap, onToggleMap, onOpenStop, destLabel }: CardProps) {
  const detailId = `trip-${it.key.replace(/[^\w-]/g, '_')}`
  const buses = it.steps.filter((s): s is BusStep => s.type === 'bus')
  const walk = mins(walkMinutes(it))
  return (
    <article className={`trip-card ${expanded ? 'open' : ''}`}>
      <button type="button" className="trip-summary" aria-expanded={expanded} aria-controls={detailId} onClick={onToggle}>
        <span className="trip-lines">
          {buses.map((b, i) => (
            <span key={i} className="trip-line">
              {i > 0 && <Icon d={I.chevron} size={14} sw={2.6} />}
              <LineChip line={b.line} small />
            </span>
          ))}
        </span>
        <span className="trip-total">
          <b>{it.totalMin}</b> min
        </span>
        <span className="trip-meta">
          <span>Llegas a las {clock(it.arrival)}</span>
          <span>{walk} min andando</span>
          <span>{it.transfers ? `${it.transfers} transbordo${it.transfers > 1 ? 's' : ''}` : 'Directo'}</span>
        </span>
        <span className={`trip-live ${it.live ? 'on' : ''}`}>
          {it.live ? <span className="dot" aria-hidden="true" /> : null}
          {it.live ? 'En vivo' : 'Estimado'}
        </span>
      </button>
      {expanded && (
        <div id={detailId} className="trip-detail">
          <ol className="trip-steps">
            {it.steps.map((s, i) =>
              s.type === 'walk' ? (
                <li key={i} className="trip-step walk">
                  <Icon d={I.walk} size={18} />
                  <span>
                    Anda {fmtDist(s.dist)} · {mins(s.min)} min
                    <small>hasta {s.to.label}</small>
                  </span>
                </li>
              ) : (
                <li key={i} className="trip-step bus">
                  <button
                    type="button"
                    className="trip-step-open"
                    aria-label={`Línea ${s.line} desde ${s.stopFrom.name}: ver tiempos de la parada ${s.stopFrom.id}`}
                    onClick={() => { buzz(); onOpenStop(s.stopFrom) }}
                  >
                    <span className="trip-step-head">
                      <LineChip line={s.line} />
                      <span>dirección {s.destino}</span>
                    </span>
                    <span>
                      Sube en <b>{s.stopFrom.name}</b> <small>(parada {s.stopFrom.id})</small>
                    </span>
                    <span className={`trip-wait ${s.live ? 'live' : 'estimated'}`}>
                      {s.live
                        ? s.waitMin < 1
                          ? 'En vivo: el autobús pasa justo al llegar tú'
                          : `En vivo: esperas unos ${Math.round(s.waitMin)} min`
                        : `Sin tiempo en vivo: espera estimada de ${mins(s.waitMin)} min`}
                    </span>
                    <span>
                      {s.nStops} parada{s.nStops === 1 ? '' : 's'} · {mins(s.rideMin)} min
                    </span>
                    <span>
                      Baja en <b>{s.stopTo.name}</b> <small>(parada {s.stopTo.id})</small>
                    </span>
                    <Icon d={I.chevron} size={16} />
                  </button>
                </li>
              )
            )}
            <li className="trip-step end">
              <Icon d={I.pin} size={18} />
              <span>Llegas a {destLabel || 'tu destino'} hacia las {clock(it.arrival)}</span>
            </li>
          </ol>
          <button type="button" className="lines-toggle trip-map-toggle" aria-expanded={showMap} onClick={onToggleMap}>
            <Icon d={I.map} size={16} /> {showMap ? 'Ocultar mapa' : 'Ver en el mapa'}
          </button>
          {showMap && (
            <div className="live-map-wrap trip-map-wrap">
              <MapBoundary>
                <Suspense fallback={<div className="skeleton tall map-loading" />}>
                  <TripMap itinerary={it} originIsMe={originIsMe} />
                </Suspense>
              </MapBoundary>
            </div>
          )}
        </div>
      )}
    </article>
  )
}
