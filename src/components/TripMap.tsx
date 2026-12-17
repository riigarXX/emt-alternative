// Mapa de un itinerario (Leaflet): tramos a pie discontinuos, tramos de bus con el trazo del recorrido,
// origen, destino y paradas de subida, bajada y transbordo. Se carga en diferido desde la pestaña Ir.
import { useEffect, useRef } from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { SOL } from '../lib/logic'
import type { Itinerary } from '../lib/planner'
import {
  BURST_ICON, BURST_LABEL_OFFSET, END_MARK, escapeHtml, ME_DOT, ME_HALO, ROUTE_CASING, ROUTE_DASHED, ROUTE_RED, STOP_MARK, TILE_OPTIONS, TILES,
} from './mapShared'

const PAD: L.PointTuple = [32, 32]
const FIT_MAX_ZOOM = 17

interface Props {
  itinerary: Itinerary
  originIsMe: boolean
}

export default function TripMap({ itinerary, originIsMe }: Props) {
  const el = useRef<HTMLDivElement>(null)
  const map = useRef<L.Map | null>(null)
  const layer = useRef<L.LayerGroup | null>(null)
  const bounds = useRef<L.LatLngBounds | null>(null)
  const touched = useRef(false)

  const fit = () => {
    const m = map.current
    const b = bounds.current
    if (!m || !b?.isValid()) return
    const size = m.getSize()
    if (size.x <= 2 * PAD[0] || size.y <= 2 * PAD[1]) return
    m.fitBounds(b, { padding: PAD, maxZoom: FIT_MAX_ZOOM, animate: false })
  }
  const fitRef = useRef(fit)
  fitRef.current = fit

  useEffect(() => {
    const node = el.current
    if (!node) return
    const m = L.map(node, { zoomControl: false, attributionControl: false }).setView([SOL.lat, SOL.lon], 13)
    L.control.attribution({ position: 'topright' }).addTo(m)
    L.tileLayer(TILES, TILE_OPTIONS).addTo(m)
    layer.current = L.layerGroup().addTo(m)
    const stopFitting = () => { touched.current = true }
    m.on('dragstart dblclick', stopFitting)
    node.addEventListener('wheel', stopFitting, { passive: true })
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

  useEffect(() => {
    const g = layer.current
    const m = map.current
    if (!g || !m) return
    g.clearLayers()
    const pts: L.LatLngTuple[] = []
    const at = (p: { lat: number; lon: number }): L.LatLngTuple => {
      const t: L.LatLngTuple = [p.lat, p.lon]
      pts.push(t)
      return t
    }
    const steps = itinerary.steps
    for (const s of steps) {
      if (s.type === 'walk') {
        L.polyline([at(s.from), at(s.to)], ROUTE_DASHED).addTo(g)
      } else {
        const line = s.path.map(at)
        L.polyline(line, ROUTE_CASING).addTo(g)
        L.polyline(line, ROUTE_RED).addTo(g)
      }
    }
    // paradas de subida, bajada y transbordo encima de los trazos
    for (const s of steps) {
      if (s.type !== 'bus') continue
      L.circleMarker(at(s.stopFrom), END_MARK).bindTooltip(escapeHtml(`${s.line} · ${s.stopFrom.name}`), { direction: 'top' }).addTo(g)
      L.circleMarker(at(s.stopTo), STOP_MARK).bindTooltip(escapeHtml(`Baja: ${s.stopTo.name}`), { direction: 'top' }).addTo(g)
    }
    const first = steps[0]
    const origin = first.type === 'walk' ? first.from : first.stopFrom
    const lastStep = steps[steps.length - 1]
    const dest = lastStep.type === 'walk' ? lastStep.to : lastStep.stopTo
    if (originIsMe) {
      L.circleMarker(at(origin), ME_HALO).addTo(g)
      L.circleMarker(at(origin), ME_DOT).addTo(g)
    } else {
      L.circleMarker(at(origin), STOP_MARK).addTo(g)
    }
    const label = 'label' in dest ? dest.label : dest.name
    L.marker(at(dest), { icon: BURST_ICON, interactive: false, keyboard: false })
      .bindTooltip(escapeHtml(label), { direction: 'top', offset: BURST_LABEL_OFFSET, permanent: true, className: 'live-map-stop-label' })
      .addTo(g)
    bounds.current = L.latLngBounds(pts)
    touched.current = false
    fitRef.current()
  }, [itinerary, originIsMe])

  return (
    <div className="live-map trip-map">
      {/* isolation: los z-index de Leaflet (hasta 1000) no deben salirse del contenedor */}
      <div ref={el} className="live-map-canvas" role="img" aria-label="Mapa del itinerario" style={{ height: '100%', position: 'relative', isolation: 'isolate', zIndex: 0 }} />
    </div>
  )
}
