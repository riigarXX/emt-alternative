// Mapa de paradas (Leaflet). Se carga en diferido: solo al entrar en la pestaña Mapa.
import { useEffect, useRef, useState } from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { SOL, stopsInBounds } from '../lib/logic'
import type { GeoPos, LatLon, LocatedStop, MapMemory, Stop } from '../lib/types'

const MIN_ZOOM = 15 // más lejos habría cientos de paradas amontonadas
const MAX_MARKERS = 150
const DEFAULT_ZOOM = 16
const USER_ZOOM = 17
const TAP_RADIUS_PX = 26

// Los marcadores se pintan en canvas, así que sus colores no pueden venir del CSS.
// Misma paleta que styles.css (colores de sistema iOS): parada como aro azul hueco, favorita amarilla con borde
// oscuro, seleccionada rellena en oscuro y "tú" como el punto azul macizo con aro blanco de iOS (forma distinta a las paradas).
const STOP: L.CircleMarkerOptions = { radius: 7, color: '#0071e3', weight: 3, fillColor: '#ffffff', fillOpacity: 1 }
const FAV: L.CircleMarkerOptions = { ...STOP, radius: 9, color: '#1c1c1e', weight: 2.5, fillColor: '#ffcc00' }
const SELECTED: L.CircleMarkerOptions = { ...STOP, radius: 12, color: '#ffffff', weight: 4, fillColor: '#1c1c1e' }
const ME = { radius: 8, color: '#fff', weight: 3, fillColor: '#007aff', fillOpacity: 1 } satisfies L.CircleMarkerOptions

// Teselas estándar de OpenStreetMap (sin clave).
const TILES = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png'
const TILE_OPTIONS: L.TileLayerOptions = {
  maxZoom: 19,
  attribution:
    '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>',
}

const isLocated = (s: Stop | undefined): s is LocatedStop => Boolean(s && Number.isFinite(s.lat))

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
}

export default function StopMap({ stops, userPos, autoCenter, centerOn, onCentered, selected, isFav, onSelect, memory }: Props) {
  const el = useRef<HTMLDivElement>(null)
  const map = useRef<L.Map | null>(null)
  const stopLayer = useRef<L.LayerGroup | null>(null)
  const meLayer = useRef<L.LayerGroup | null>(null)
  const shown = useRef<LocatedStop[]>([])
  const select = useRef(onSelect)
  select.current = onSelect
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
      let best: LocatedStop | null = null
      let bestPx = TAP_RADIUS_PX
      for (const s of shown.current) {
        const px = m.latLngToContainerPoint([s.lat, s.lon]).distanceTo(e.containerPoint)
        if (px <= bestPx) {
          best = s
          bestPx = px
        }
      }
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
    if (m.getZoom() < MIN_ZOOM) {
      setHint('Acerca el mapa para ver las paradas')
      return
    }
    const b = m.getBounds().pad(0.05)
    const c = m.getCenter()
    const found = stopsInBounds(
      stops || [],
      { south: b.getSouth(), west: b.getWest(), north: b.getNorth(), east: b.getEast() },
      { lat: c.lat, lon: c.lng },
      MAX_MARKERS
    )
    setHint(found.total > found.stops.length ? 'Acerca el mapa para ver todas las paradas' : '')
    // la seleccionada va la última para quedar por encima
    const list: LocatedStop[] = found.stops.filter((s) => s.id !== selected?.id)
    if (isLocated(selected)) list.push(selected)
    shown.current = list
    for (const s of list) {
      const style = s.id === selected?.id ? SELECTED : isFav(s.id) ? FAV : STOP
      L.circleMarker([s.lat, s.lon], { ...style, interactive: false }).addTo(layer)
    }
  }, [moves, stops, selected, isFav])

  useEffect(() => {
    const layer = meLayer.current
    if (!layer) return
    layer.clearLayers()
    if (!userPos) return
    const at: L.LatLngTuple = [userPos.lat, userPos.lon]
    if (userPos.accuracy) L.circle(at, { radius: userPos.accuracy, weight: 1, color: ME.fillColor, fillOpacity: 0.12, interactive: false }).addTo(layer)
    L.circleMarker(at, { ...ME, interactive: false }).addTo(layer)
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

  return (
    <>
      {/* isolation: los z-index de Leaflet (hasta 1000) no deben tapar la barra, el aviso ni la hoja */}
      {/* data-pointer: Leaflet enfoca el mapa por código al tocarlo; así el anillo de foco queda solo para teclado */}
      <div ref={el} className="map-canvas" role="application" aria-label="Mapa de paradas" style={{ height: 'var(--map-h, 60dvh)', position: 'relative', isolation: 'isolate', zIndex: 0 }}
        onPointerDown={(e) => { e.currentTarget.dataset.pointer = '' }}
        onKeyDown={(e) => { delete e.currentTarget.dataset.pointer }}
        onBlur={(e) => { delete e.currentTarget.dataset.pointer }}
      />
      {hint && <p className="map-hint" role="status">{hint}</p>}
    </>
  )
}
