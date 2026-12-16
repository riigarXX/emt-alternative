import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react'
import { useBikeStations } from '../hooks/useBikeStations'
import type { Geolocation } from '../hooks/useGeolocation'
import { useLocalStorage } from '../hooks/useLocalStorage'
import { useStopReturn } from '../hooks/useStopReturn'
import { useStops } from '../hooks/useStops'
import { useVisible } from '../hooks/useVisible'
import { bikeLevel } from '../lib/bicimad'
import { ago, buzz, fmtDist } from '../lib/format'
import { haversine } from '../lib/geo'
import { isFar, nearestStops } from '../lib/logic'
import type { BikeStation, GeoStatus, LatLon, MapMemory, NearbyLayer, RouteParams, Stop } from '../lib/types'
import { Icon, I } from './Icon'
import { MapBoundary } from './MapBoundary'
import { StarButton, StopLines, StopNumber, StopRow, StopsError } from './StopRow'
import { StopView, type StopTools } from './StopView'

const StopMap = lazy(() => import('./StopMap'))

export type NearbyMode = 'map' | 'list'

interface Props {
  geo: Geolocation
  mode: NearbyMode
  setMode: (m: NearbyMode) => void
  mapMemory: MapMemory
  open: Stop | undefined
  peek: Stop | undefined
  onSelect: (s: Stop | null) => void
  onOpen: (s: Stop) => void
  onBack: () => void
  isFav: (id: string) => boolean
  toggleFav: (s: Stop) => void
  onOpenRoute: (r: RouteParams) => void
  tools: StopTools
}

const MODES: [NearbyMode, string, string][] = [['map', 'Mapa', I.map], ['list', 'Lista', I.pin]]
const LAYERS: [NearbyLayer, string, string][] = [['bus', 'Bus', I.bus], ['bike', 'BiciMAD', I.bike]]
const NEAR_BIKES = 10

/* ---------- Cercanas: mapa y lista ---------- */
export function Nearby({ geo, mode, setMode, mapMemory, open, peek, onSelect, onOpen, onBack, isFav, toggleFav, onOpenRoute, tools }: Props) {
  const { stops, err, retry } = useStops()
  const { pos, status, request } = geo
  const visible = useVisible()
  const [centerOn, setCenterOn] = useState<LatLon | null>(null)
  const nearest = useMemo(() => (stops && pos ? nearestStops(stops, pos) : []), [stops, pos])
  const far = isFar(nearest)
  const openStop = useStopReturn(open, onOpen)
  const clearCenter = useCallback(() => setCenterOn(null), [])

  // BiciMAD solo se descarga (y refresca) con su capa activa y sin una parada abierta encima
  const [layer, setLayer] = useLocalStorage<NearbyLayer>('bus.nearbyLayer', 'bus')
  const bikeLayer = layer === 'bike'
  const bikes = useBikeStations(bikeLayer && !open)
  const [bikeId, setBikeId] = useState<string | null>(null)
  // se busca en la última lista para que la tarjeta muestre los datos recién refrescados
  const selBike = (bikeLayer && bikeId && bikes.stations?.find((s) => s.id === bikeId)) || null
  const nearestBikes = useMemo(
    () => (bikeLayer && bikes.stations && pos ? nearestStops(bikes.stations, pos, NEAR_BIKES) : []),
    [bikeLayer, bikes.stations, pos]
  )
  const bikesFar = isFar(nearestBikes)
  const selectBike = useCallback((s: BikeStation | null) => {
    if (s) buzz()
    setBikeId(s?.id ?? null)
  }, [])

  // se pide al entrar en la pestaña y se refresca al volver del segundo plano
  useEffect(() => {
    if (visible) request()
  }, [visible, request])

  if (open) {
    return <StopView stop={open} fav={isFav(open.id)} onToggleFav={() => toggleFav(open)} onBack={onBack} onOpenRoute={onOpenRoute} tools={tools} />
  }

  const recenter = async () => {
    buzz()
    if (pos) setCenterOn({ ...pos })
    const fresh = await request()
    if (fresh) setCenterOn(fresh)
  }
  const switchLayer = (l: NearbyLayer) => {
    if (l === layer) return
    buzz()
    if (peek) onSelect(null)
    setBikeId(null)
    setLayer(l)
  }
  const showBikeOnMap = (s: BikeStation) => {
    setBikeId(s.id)
    setCenterOn({ lat: s.lat, lon: s.lon })
    setMode('map')
  }
  const bikesPending = !bikes.stations && !bikes.error
  const bikesError = bikes.error ? <BikesError stale={Boolean(bikes.stations)} onRetry={bikes.retry} /> : null
  const problem = status === 'denied' || status === 'unsupported' || status === 'error'
  const locating = !pos && (status === 'idle' || status === 'loading')

  return (
    <>
      <div className="navbar">
        <span className="navbar-side" />
        <span className="navbar-title" aria-hidden="true">Cerca de ti</span>
        <span className="navbar-side" />
      </div>
      <header className="hero nearby-hero">
        <h1>Cerca de ti</h1>
        <div className="segmented" role="group" aria-label="Cómo ver las paradas">
          {MODES.map(([id, label, icon]) => (
            <button key={id} type="button" className={mode === id ? 'on' : ''} aria-pressed={mode === id} onClick={() => setMode(id)}>
              <Icon d={icon} size={18} /> {label}
            </button>
          ))}
        </div>
        <div className="segmented layer-switch" role="group" aria-label="Qué mostrar">
          {LAYERS.map(([id, label, icon]) => (
            <button key={id} type="button" className={layer === id ? 'on' : ''} aria-pressed={layer === id} onClick={() => switchLayer(id)}>
              <Icon d={icon} size={18} /> {label}
            </button>
          ))}
        </div>
      </header>

      {mode === 'map' ? (
        <main className="map-main">
          <div className={`map-wrap ${(bikeLayer ? selBike : peek) ? 'has-peek' : ''}`}>
            <MapBoundary>
              <Suspense fallback={<div className="skeleton tall map-loading" />}>
                <StopMap
                  stops={stops}
                  userPos={pos}
                  autoCenter={bikeLayer ? (bikes.stations && !bikesFar ? pos : null) : stops && !far ? pos : null}
                  centerOn={centerOn}
                  onCentered={clearCenter}
                  selected={peek}
                  isFav={isFav}
                  onSelect={onSelect}
                  memory={mapMemory}
                  layer={layer}
                  bikes={bikeLayer ? bikes.stations : null}
                  selectedBike={selBike}
                  onSelectBike={selectBike}
                />
              </Suspense>
            </MapBoundary>
            <div className="map-notices">
              {bikeLayer ? (
                <>
                  {bikesPending && <p className="map-note" role="status">Cargando estaciones de BiciMAD…</p>}
                  {bikesError}
                </>
              ) : (
                <>
                  {!stops && !err && <p className="map-note" role="status">Cargando paradas…</p>}
                  {err && <StopsError message={err} onRetry={retry} />}
                </>
              )}
              {locating && <p className="map-note" role="status">Buscando tu ubicación…</p>}
              {problem && <GeoProblem status={status} onRetry={request} compact />}
              {!bikeLayer && far && <p className="map-note" role="status">Estás lejos de Madrid: la parada más cercana está a {fmtDist(nearest[0].dist)}.</p>}
              {bikeLayer && bikesFar && <p className="map-note" role="status">Estás lejos de Madrid: la estación de BiciMAD más cercana está a {fmtDist(nearestBikes[0].dist)}.</p>}
            </div>
            <button type="button" className={`map-locate ${status === 'loading' ? 'busy' : ''}`} aria-label="Centrar en mi posición" onClick={recenter}>
              <Icon d={I.locate} size={24} />
            </button>
            {!bikeLayer && peek && (
              <StopPeek
                stop={peek}
                distance={pos ? haversine(pos, peek) : null}
                fav={isFav(peek.id)}
                onToggleFav={() => toggleFav(peek)}
                onOpen={() => openStop(peek)}
                onClose={() => onSelect(null)}
              />
            )}
            {selBike && (
              <BikePeek
                station={selBike}
                distance={pos ? haversine(pos, selBike) : null}
                updated={ago(bikes.t, bikes.now)}
                onClose={() => setBikeId(null)}
              />
            )}
          </div>
        </main>
      ) : bikeLayer ? (
        <main>
          {problem && <GeoProblem status={status} onRetry={request} />}
          {locating && (
            <>
              <p className="hint-c" role="status">Buscando tu ubicación…</p>
              <div className="skeleton tall" />
            </>
          )}
          {pos && bikesPending && (
            <>
              <p className="hint-c" role="status">Cargando estaciones de BiciMAD…</p>
              <div className="skeleton tall" />
            </>
          )}
          {bikesError}
          {bikesFar && (
            <div className="empty small">
              <h2>Estás lejos de Madrid</h2>
              <p>La estación de BiciMAD más cercana está a {fmtDist(nearestBikes[0].dist)}.</p>
              <button type="button" className="primary" onClick={() => { mapMemory.view = null; setMode('map') }}>
                <Icon d={I.map} size={20} /> Ver el mapa de Madrid
              </button>
            </div>
          )}
          {!bikesFar && nearestBikes.length > 0 && (
            <>
              <div className="near-bar">
                <span>Las {nearestBikes.length} estaciones más cercanas · actualizado {ago(bikes.t, bikes.now)}</span>
                <button type="button" disabled={status === 'loading'} onClick={() => { buzz(); request() }}>
                  <Icon d={I.locate} size={18} /> {status === 'loading' ? 'Ubicando…' : 'Actualizar ubicación'}
                </button>
              </div>
              {nearestBikes.map((s) => (
                <BikeRow key={s.id} station={s} distance={s.dist} onOpen={() => showBikeOnMap(s)} />
              ))}
            </>
          )}
        </main>
      ) : (
        <main>
          {problem && <GeoProblem status={status} onRetry={request} />}
          {locating && (
            <>
              <p className="hint-c" role="status">Buscando tu ubicación…</p>
              <div className="skeleton tall" />
            </>
          )}
          {pos && !stops && (err ? <StopsError message={err} onRetry={retry} /> : (
            <>
              <p className="hint-c" role="status">Cargando paradas… (solo la primera vez)</p>
              <div className="skeleton tall" />
            </>
          ))}
          {far && (
            <div className="empty small">
              <h2>Estás lejos de Madrid</h2>
              <p>La parada de la EMT más cercana está a {fmtDist(nearest[0].dist)}.</p>
              <button type="button" className="primary" onClick={() => { mapMemory.view = null; setMode('map') }}>
                <Icon d={I.map} size={20} /> Ver el mapa de Madrid
              </button>
            </div>
          )}
          {!far && nearest.length > 0 && (
            <>
              <div className="near-bar">
                <span>Las {nearest.length} más cercanas</span>
                <button type="button" disabled={status === 'loading'} onClick={() => { buzz(); request() }}>
                  <Icon d={I.locate} size={18} /> {status === 'loading' ? 'Ubicando…' : 'Actualizar ubicación'}
                </button>
              </div>
              {nearest.map((s) => (
                <StopRow key={s.id} stop={s} distance={s.dist} fav={isFav(s.id)} onOpen={() => openStop(s)} onToggleFav={() => toggleFav(s)} />
              ))}
            </>
          )}
        </main>
      )}
    </>
  )
}

const GEO_TITLES: Partial<Record<GeoStatus, string>> = {
  denied: 'Sin permiso de ubicación',
  unsupported: 'Ubicación no disponible',
  error: 'No se pudo obtener tu ubicación',
}

function GeoProblem({ status, onRetry, compact }: { status: GeoStatus; onRetry: () => void; compact?: boolean }) {
  return (
    <div className={`geo-note ${compact ? 'compact' : ''}`} role="status">
      <strong>{GEO_TITLES[status]}</strong>
      {status === 'denied' && (
        <details open={!compact}>
          <summary>Cómo activarla</summary>
          <p>Android (Chrome): toca el icono junto a la dirección, entra en Permisos y permite Ubicación. Si la app está instalada: Ajustes del móvil, Aplicaciones, Bus Madrid (o Chrome), Permisos, Ubicación.</p>
          <p>iPhone: Ajustes, Privacidad y seguridad, Localización, Sitios web de Safari, «Al usar la app».</p>
          <p>Después vuelve aquí y pulsa Reintentar.</p>
        </details>
      )}
      {status === 'unsupported' && <p>Este navegador no permite obtenerla. Abre la app con https en un navegador actualizado.</p>}
      {status === 'error' && <p>Comprueba que el GPS está activado e inténtalo de nuevo.</p>}
      {status !== 'unsupported' && <button type="button" className="retry" onClick={() => { buzz(); onRetry() }}>Reintentar</button>}
    </div>
  )
}

interface StopPeekProps {
  stop: Stop
  distance: number | null
  fav: boolean
  onToggleFav: () => void
  onOpen: () => void
  onClose: () => void
}

function StopPeek({ stop, distance, fav, onToggleFav, onOpen, onClose }: StopPeekProps) {
  return (
    <section className="peek" aria-label={`Parada ${stop.id}`}>
      <div className="peek-head">
        <div className="peek-info">
          <span className="result-meta">
            <StopNumber id={stop.id} />
            {distance != null && <span className="distance">{fmtDist(distance)}</span>}
          </span>
          <strong>{stop.name}</strong>
          <StopLines lines={stop.lines} />
        </div>
        <StarButton fav={fav} onClick={onToggleFav} />
        <button type="button" className="icon-btn light" aria-label="Cerrar" onClick={onClose}><Icon d={I.close} size={20} /></button>
      </div>
      <button type="button" className="primary peek-cta" onClick={onOpen}>
        <Icon d={I.bus} size={20} /> Ver tiempos
      </button>
    </section>
  )
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

// Bicis disponibles (coloreadas por disponibilidad) y anclajes libres; inactiva, un aviso en gris.
function BikeCounts({ station }: { station: BikeStation }) {
  if (!station.active) return <p className="bike-off-note">Estación fuera de servicio</p>
  return (
    <div className="bike-counts">
      <span className={`bike-count bike-${bikeLevel(station)}`}>{plural(station.bikes, 'bici', 'bicis')}</span>
      <span className="bike-count bike-docks">{plural(station.docks, 'anclaje libre', 'anclajes libres')}</span>
    </div>
  )
}

function BikesError({ stale, onRetry }: { stale: boolean; onRetry: () => void }) {
  return (
    <div className="err" role="alert">
      {stale ? 'No se pudo actualizar BiciMAD: se ven los últimos datos.' : 'BiciMAD no disponible ahora.'}
      <button type="button" className="retry" onClick={() => { buzz(); onRetry() }}>Reintentar</button>
    </div>
  )
}

function BikeRow({ station, distance, onOpen }: { station: BikeStation; distance: number; onOpen: () => void }) {
  return (
    <button type="button" className={`bike-row ${station.active ? '' : 'off'}`} onClick={onOpen}>
      <span className="bike-row-info">
        <strong>{station.name}</strong>
        <span className="distance">{fmtDist(distance)}</span>
      </span>
      <BikeCounts station={station} />
    </button>
  )
}

interface BikePeekProps {
  station: BikeStation
  distance: number | null
  updated: string
  onClose: () => void
}

function BikePeek({ station, distance, updated, onClose }: BikePeekProps) {
  return (
    <section className={`peek bike-peek ${station.active ? '' : 'off'}`} aria-label={`Estación de BiciMAD ${station.name}`}>
      <div className="peek-head">
        <div className="peek-info">
          <span className="result-meta">
            <span className="bike-tag">BiciMAD</span>
            {distance != null && <span className="distance">{fmtDist(distance)}</span>}
          </span>
          <strong>{station.name}</strong>
          {station.address && <span className="bike-address">{station.address}</span>}
        </div>
        <button type="button" className="icon-btn light" aria-label="Cerrar" onClick={onClose}><Icon d={I.close} size={20} /></button>
      </div>
      <BikeCounts station={station} />
      <p className="bike-updated">Actualizado {updated}</p>
    </section>
  )
}
