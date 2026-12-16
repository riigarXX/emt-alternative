// Mapa de paradas (Leaflet). Se carga en diferido: solo al entrar en la pestaña Mapa.
import { useEffect, useRef, useState } from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { SOL, stopsInBounds } from '../lib/logic'
import type { BikeStation, GeoPos, LatLon, LocatedStop, MapMemory, NearbyLayer, Stop } from '../lib/types'
import { BURST_BIG_ICON, FAV_ICON, ME_ACCURACY, ME_DOT, ME_HALO, STOP_MARK, TILE_OPTIONS, TILES, bikeIcon } from './mapShared'

const MIN_ZOOM = 15 // más lejos habría cientos de paradas amontonadas
const MAX_MARKERS = 150
const DEFAULT_ZOOM = 16
const USER_ZOOM = 17
const TAP_RADIUS_PX = 26
// BiciMAD: ~600 estaciones bastante más espaciadas que las paradas, pero cada una es un icono HTML
const BIKE_MIN_ZOOM = 14
const MAX_BIKE_MARKERS = 120

// Paradas como círculos en canvas (baratos, hasta 150); solo las favoritas (estrella roja) y la
// seleccionada (estallido grande) son iconos HTML, que son pocos. "Tú" es un punto negro con halo rojo.
const STOP: L.CircleMarkerOptions = { ...STOP_MARK, radius: 7 }

const isLocated = (s: Stop | undefined): s is LocatedStop => Boolean(s && Number.isFinite(s.lat))

// Lo más próximo al dedo dentro del radio de toque, o null.
function closestTo<T extends LatLon>(m: L.Map, list: T[], at: L.Point): T | null {
  let best: T | null = null
  let bestPx = TAP_RADIUS_PX
  for (const s of list) {
    const px = m.latLngToContainerPoint([s.lat, s.lon]).distanceTo(at)
    if (px <= bestPx) {
      best = s
      bestPx = px
    }
  }
  return best
}

interface Props {
  stops: Stop[] | null
  userPos: GeoPos | null
  autoCenter: LatLon | null
  centerOn: LatLon | null
  onCentered: () => void
  selected: Stop | undefined
  isFav: (id: string) => boolean
  onSelect: (s: Stop | null) => void
  // objeto mutable del padre que conserva la vista al desmontar el mapa
  memory: MapMemory
  // capa BiciMAD: en lugar de paradas se pintan estaciones
  layer?: NearbyLayer
  bikes?: BikeStation[] | null
  selectedBike?: BikeStation | null
  onSelectBike?: (s: BikeStation | null) => void
}

export default function StopMap({ stops, userPos, autoCenter, centerOn, onCentered, selected, isFav, onSelect, memory, layer = 'bus', bikes, selectedBike, onSelectBike }: Props) {
  const el = useRef<HTMLDivElement>(null)
  const map = useRef<L.Map | null>(null)
  const stopLayer = useRef<L.LayerGroup | null>(null)
  const meLayer = useRef<L.LayerGroup | null>(null)
  const shown = useRef<LocatedStop[]>([])
  const shownBikes = useRef<BikeStation[]>([])
  const select = useRef(onSelect)
  select.current = onSelect
  const selectBike = useRef(onSelectBike)
  selectBike.current = onSelectBike
  const bikeMode = layer === 'bike'
  const bikeModeRef = useRef(bikeMode)
  bikeModeRef.current = bikeMode
  const [moves, setMoves] = useState(0)
  const [hint, setHint] = useState('')

  useEffect(() => {
    const node = el.current
    if (!node) return
    const start = memory.view || { center: [SOL.lat, SOL.lon] as [number, number], zoom: DEFAULT_ZOOM }
    const m = L.map(node, { preferCanvas: true, zoomControl: false, attributionControl: false }).setView(start.center, start.zoom)
    // arriba para que no la tapen la tarjeta de parada ni la barra de pestañas
    L.control.attribution({ position: 'topright' }).addTo(m)
    L.tileLayer(TILES, TILE_OPTIONS).addTo(m)
    stopLayer.current = L.layerGroup().addTo(m)
    meLayer.current = L.layerGroup().addTo(m)

    m.on('moveend', () => {
      const c = m.getCenter()
      memory.view = { center: [c.lat, c.lng], zoom: m.getZoom() }
      setMoves((n) => n + 1)
    })
    // si el usuario ya está explorando, no le movemos el mapa cuando llegue el GPS
    m.on('dragstart', () => { memory.autoCentered = true })
    // En vez de depender de acertar en el círculo, se elige la parada más próxima al dedo.
    m.on('click', (e: L.LeafletMouseEvent) => {
      if (bikeModeRef.current) {
        const bike = closestTo(m, shownBikes.current, e.containerPoint)
        if (bike) memory.autoCentered = true
        selectBike.current?.(bike)
        return
      }
      const best = closestTo(m, shown.current, e.containerPoint)
      if (best) memory.autoCentered = true
      select.current(best)
    })

    const resize = window.ResizeObserver && new ResizeObserver(() => m.invalidateSize())
    resize?.observe(node)
    map.current = m
    setMoves((n) => n + 1)
    return () => {
      resize?.disconnect()
      m.remove()
      map.current = null
    }
  }, [memory])

  useEffect(() => {
    const m = map.current
    const layer = stopLayer.current
    if (!m || !layer) return
    layer.clearLayers()
    shown.current = []
    shownBikes.current = []
    if (m.getZoom() < (bikeMode ? BIKE_MIN_ZOOM : MIN_ZOOM)) {
      setHint(bikeMode ? 'Acerca el mapa para ver las estaciones' : 'Acerca el mapa para ver las paradas')
      return
    }
    const b = m.getBounds().pad(0.05)
    const c = m.getCenter()
    const area = { south: b.getSouth(), west: b.getWest(), north: b.getNorth(), east: b.getEast() }
    const center = { lat: c.lat, lon: c.lng }
    if (bikeMode) {
      const found = stopsInBounds(bikes || [], area, center, MAX_BIKE_MARKERS)
      setHint(found.total > found.stops.length ? 'Acerca el mapa para ver todas las estaciones' : '')
      const list: BikeStation[] = found.stops.filter((s) => s.id !== selectedBike?.id)
      if (selectedBike) list.push(selectedBike)
      shownBikes.current = list
      for (const s of list) {
        const sel = s.id === selectedBike?.id
        L.marker([s.lat, s.lon], { icon: bikeIcon(s, sel), interactive: false, keyboard: false, zIndexOffset: sel ? 1000 : 0 }).addTo(layer)
      }
      return
    }
    const found = stopsInBounds(stops || [], area, center, MAX_MARKERS)
    setHint(found.total > found.stops.length ? 'Acerca el mapa para ver todas las paradas' : '')
    // la seleccionada va la última para quedar por encima
    const list: LocatedStop[] = found.stops.filter((s) => s.id !== selected?.id)
    if (isLocated(selected)) list.push(selected)
    shown.current = list
    for (const s of list) {
      if (s.id === selected?.id) L.marker([s.lat, s.lon], { icon: BURST_BIG_ICON, interactive: false, keyboard: false, zIndexOffset: 1000 }).addTo(layer)
      else if (isFav(s.id)) L.marker([s.lat, s.lon], { icon: FAV_ICON, interactive: false, keyboard: false }).addTo(layer)
      else L.circleMarker([s.lat, s.lon], STOP).addTo(layer)
    }
  }, [moves, stops, selected, isFav, bikeMode, bikes, selectedBike])

  useEffect(() => {
    const layer = meLayer.current
    if (!layer) return
    layer.clearLayers()
    if (!userPos) return
    const at: L.LatLngTuple = [userPos.lat, userPos.lon]
    if (userPos.accuracy) L.circle(at, { ...ME_ACCURACY, radius: userPos.accuracy }).addTo(layer)
    L.circleMarker(at, ME_HALO).addTo(layer)
    L.circleMarker(at, ME_DOT).addTo(layer)
  }, [userPos])

  // primera vez que hay posición útil: centrar en ella
  useEffect(() => {
    if (!autoCenter || memory.autoCentered || !map.current) return
    memory.autoCentered = true
    map.current.setView([autoCenter.lat, autoCenter.lon], USER_ZOOM)
  }, [autoCenter, memory])

  // petición explícita del botón "mi posición"
  useEffect(() => {
    const m = map.current
    if (!centerOn || !m) return
    memory.autoCentered = true
    m.setView([centerOn.lat, centerOn.lon], Math.max(m.getZoom(), USER_ZOOM))
    onCentered()
  }, [centerOn, onCentered, memory])

  // que la tarjeta inferior no tape la parada elegida
  useEffect(() => {
    if (isLocated(selected)) {
      map.current?.panInside([selected.lat, selected.lon], { paddingTopLeft: [30, 50], paddingBottomRight: [30, 300] })
    }
  }, [selected?.id])

  useEffect(() => {
    if (selectedBike) {
      map.current?.panInside([selectedBike.lat, selectedBike.lon], { paddingTopLeft: [30, 50], paddingBottomRight: [30, 300] })
    }
  }, [selectedBike?.id])

  return (
    <>
      {/* isolation: los z-index de Leaflet (hasta 1000) no deben tapar la barra, el aviso ni la hoja */}
      {/* data-pointer: Leaflet enfoca el mapa por código al tocarlo; así el anillo de foco queda solo para teclado */}
      <div ref={el} className="map-canvas" role="application" aria-label={bikeMode ? 'Mapa de estaciones de BiciMAD' : 'Mapa de paradas'} style={{ height: 'var(--map-h, 60dvh)', position: 'relative', isolation: 'isolate', zIndex: 0 }}
        onPointerDown={(e) => { e.currentTarget.dataset.pointer = '' }}
        onKeyDown={(e) => { delete e.currentTarget.dataset.pointer }}
        onBlur={(e) => { delete e.currentTarget.dataset.pointer }}
      />
      {hint && <p className="map-hint" role="status">{hint}</p>}
    </>
  )
}
