// Mapa del recorrido de una línea en un sentido (Leaflet). Se carga en diferido desde la vista de línea.
import { useEffect, useRef } from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { SOL } from '../lib/logic'
import type { GeoPos, RouteStop } from '../lib/types'
import { escapeHtml, TILE_OPTIONS, TILES } from './mapShared'

const PAD: L.PointTuple = [32, 32]
const FIT_MAX_ZOOM = 16
const TAP_RADIUS_PX = 26

// Se pinta en SVG: los colores no pueden venir del CSS. Misma paleta que el mapa del bus en vivo.
const ROUTE_LINE: L.PolylineOptions = { color: '#007aff', weight: 5, opacity: 0.85, interactive: false, lineCap: 'round', lineJoin: 'round' }
const STOP_DOT: L.CircleMarkerOptions = { radius: 6, color: '#007aff', weight: 3, fillColor: '#fff', fillOpacity: 1, interactive: false }
const END_DOT: L.CircleMarkerOptions = { ...STOP_DOT, radius: 8, fillColor: '#007aff' }
const REF_DOT: L.CircleMarkerOptions = { radius: 9, color: '#fff', weight: 3, fillColor: '#1c1c1e', fillOpacity: 1, interactive: false }
const ME: L.CircleMarkerOptions = { radius: 8, color: '#fff', weight: 3, fillColor: '#007aff', fillOpacity: 1, interactive: false }

interface Props {
  stops: RouteStop[]
  line: string
  refIdx: number // parada destacada (la más cercana o la favorita); -1 si ninguna
  refLabel: string
  userPos: GeoPos | null
  onOpenStop: (idx: number) => void
}

export default function LineMap({ stops, line, refIdx, refLabel, userPos, onOpenStop }: Props) {
  const el = useRef<HTMLDivElement>(null)
  const map = useRef<L.Map | null>(null)
  const routeLayer = useRef<L.LayerGroup | null>(null)
  const meLayer = useRef<L.LayerGroup | null>(null)
  const shown = useRef<RouteStop[]>([])
  const open = useRef(onOpenStop)
  open.current = onOpenStop
  // hasta que el usuario mueve el mapa, cada cambio de tamaño vuelve a encuadrar el recorrido entero
  const touched = useRef(false)

  const fit = () => {
    const m = map.current
    const pts = shown.current.flatMap((s): L.LatLngTuple[] => (s.pos ? [[s.pos.lat, s.pos.lon]] : []))
    if (!m || !pts.length) return
    const size = m.getSize()
    if (size.x <= 2 * PAD[0] || size.y <= 2 * PAD[1]) return // contenedor aún sin tamaño real
    m.fitBounds(L.latLngBounds(pts), { padding: PAD, maxZoom: FIT_MAX_ZOOM, animate: false })
  }
  const fitRef = useRef(fit)
  fitRef.current = fit

  useEffect(() => {
    const node = el.current
    if (!node) return
    const m = L.map(node, { zoomControl: false, attributionControl: false }).setView([SOL.lat, SOL.lon], 13)
    L.control.attribution({ position: 'topright' }).addTo(m)
    L.tileLayer(TILES, TILE_OPTIONS).addTo(m)
    routeLayer.current = L.layerGroup().addTo(m)
    meLayer.current = L.layerGroup().addTo(m)
    const stopFitting = () => { touched.current = true }
    m.on('dragstart dblclick', stopFitting)
    node.addEventListener('wheel', stopFitting, { passive: true })
    // como en el mapa de paradas: gana la parada más próxima al dedo, sin tener que acertar en el punto
    m.on('click', (e: L.LeafletMouseEvent) => {
      let best = -1
      let bestPx = TAP_RADIUS_PX
      shown.current.forEach((s, i) => {
        if (!s.pos) return
        const px = m.latLngToContainerPoint([s.pos.lat, s.pos.lon]).distanceTo(e.containerPoint)
        if (px <= bestPx) {
          best = i
          bestPx = px
        }
      })
      if (best >= 0) open.current(best)
    })
    const resize = window.ResizeObserver && new ResizeObserver(() => {
      m.invalidateSize()
      if (!touched.current) fitRef.current()
    })
    resize?.observe(node)
    map.current = m
    return () => {
      resize?.disconnect()
      node.removeEventListener('wheel', stopFitting)
      m.remove()
      map.current = null
    }
  }, [])

  // con otro sentido (otras paradas) se vuelve a encuadrar; cambiar la parada destacada no mueve el mapa
  useEffect(() => {
    shown.current = stops
    touched.current = false
    fitRef.current()
  }, [stops])

  useEffect(() => {
    const layer = routeLayer.current
    if (!layer) return
    layer.clearLayers()
    L.polyline(stops.flatMap((s): L.LatLngTuple[] => (s.pos ? [[s.pos.lat, s.pos.lon]] : [])), ROUTE_LINE).addTo(layer)
    const last = stops.length - 1
    stops.forEach((s, i) => {
      if (!s.pos || i === refIdx) return
      L.circleMarker([s.pos.lat, s.pos.lon], i === 0 || i === last ? END_DOT : STOP_DOT).addTo(layer)
    })
    const ref = stops[refIdx]?.pos
    if (ref) {
      L.circleMarker([ref.lat, ref.lon], REF_DOT)
        .bindTooltip(escapeHtml(refLabel), { direction: 'top', offset: [0, -10], permanent: true, className: 'live-map-stop-label' })
        .addTo(layer)
    }
  }, [stops, refIdx, refLabel])

  useEffect(() => {
    const layer = meLayer.current
    if (!layer) return
    layer.clearLayers()
    if (userPos) L.circleMarker([userPos.lat, userPos.lon], ME).addTo(layer)
  }, [userPos])

  return (
    <div className="live-map">
      {/* isolation: los z-index de Leaflet (hasta 1000) no deben salirse del contenedor */}
      <div ref={el} className="live-map-canvas" role="application" aria-label={`Mapa del recorrido de la línea ${line}`} style={{ height: '100%', position: 'relative', isolation: 'isolate', zIndex: 0 }} />
    </div>
  )
}
