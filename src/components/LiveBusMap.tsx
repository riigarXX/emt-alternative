// Mapa del recorrido con el bus en vivo (Leaflet). Se carga en diferido desde la hoja de recorrido.
import { useEffect, useRef } from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { buzz } from '../lib/format'
import { SOL } from '../lib/logic'
import type { LatLon, RouteInfo } from '../lib/types'
import { Icon, I } from './Icon'

const ANIM_MS = 1000
const FOCUS_ZOOM = 16
const FIT_PADDING: L.PointTuple = [48, 48]
const FIT_MAX_ZOOM = 17

// Polilíneas y paradas se pintan en SVG/canvas: sus colores no pueden venir del CSS.
// Misma paleta que styles.css: azul de línea diurna (--day), tinta (--ink) y gris de lo ya recorrido.
const ROUTE_LINE: L.PolylineOptions = { color: '#0a57b0', weight: 4, opacity: 0.3, interactive: false, lineCap: 'round', lineJoin: 'round' }
const AHEAD_LINE: L.PolylineOptions = { color: '#0a57b0', weight: 6, opacity: 0.95, interactive: false, lineCap: 'round', lineJoin: 'round' }
const STOP_DOT: L.CircleMarkerOptions = { radius: 5, color: '#0a57b0', weight: 3, fillColor: '#fff', fillOpacity: 1, interactive: false }
const PASSED_DOT: L.CircleMarkerOptions = { ...STOP_DOT, color: '#9a9ca3' }
const USER_DOT: L.CircleMarkerOptions = { radius: 9, color: '#fff', weight: 3, fillColor: '#16171a', fillOpacity: 1, interactive: false }

// Teselas CARTO Voyager (gratuitas, sin clave): más limpias que las de OSM y con la misma base de datos.
const TILES = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png'
const TILE_OPTIONS: L.TileLayerOptions = {
  maxZoom: 19,
  attribution:
    '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>',
}

export interface BusOnMap {
  pos: LatLon
  estimated: boolean // sin GPS: se usa la parada estimada del recorrido
}

interface Props {
  route: RouteInfo | null
  from: number // tramo del recorrido que se dibuja con paradas
  to: number
  line: string
  bus: BusOnMap | null
  note: string // antigüedad del dato o aviso de posición estimada
}

const escapeHtml = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] ?? c)

const busIcon = (line: string, estimated: boolean) =>
  L.divIcon({
    className: 'live-bus-icon',
    // tamaño 0: el contenido se centra con CSS y así el ancho se adapta a la etiqueta de la línea
    iconSize: [0, 0],
    html: `<span class="live-bus${estimated ? ' is-estimated' : ''}"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${I.bus}"/></svg><b>${escapeHtml(line)}</b></span>`,
  })

const reducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

const easeInOut = (k: number) => (k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2)

export default function LiveBusMap({ route, from, to, line, bus, note }: Props) {
  const el = useRef<HTMLDivElement>(null)
  const map = useRef<L.Map | null>(null)
  const routeLayer = useRef<L.LayerGroup | null>(null)
  const marker = useRef<L.Marker | null>(null)
  const raf = useRef(0)
  // encuadre: 'none' → aún nada; 'partial' → solo uno de los dos puntos; 'done' → bus y parada
  const framed = useRef<'none' | 'partial' | 'done'>('none')
  const userMoved = useRef(false)

  const busLat = bus?.pos.lat
  const busLon = bus?.pos.lon
  const estimated = Boolean(bus?.estimated)
  const userPos = route?.stops[route.userIdx]?.pos ?? null

  useEffect(() => {
    const node = el.current
    if (!node) return
    const m = L.map(node, { zoomControl: false, attributionControl: false }).setView([SOL.lat, SOL.lon], 14)
    L.control.attribution({ position: 'topright' }).addTo(m)
    L.tileLayer(TILES, TILE_OPTIONS).addTo(m)
    routeLayer.current = L.layerGroup().addTo(m)
    // si el usuario mueve el mapa, ya no se le reencuadra solo
    m.on('dragstart', () => { userMoved.current = true })

    // la hoja entra animada: el tamaño real del contenedor llega después
    const resize = window.ResizeObserver && new ResizeObserver(() => m.invalidateSize())
    resize?.observe(node)
    map.current = m
    return () => {
      cancelAnimationFrame(raf.current)
      resize?.disconnect()
      m.remove()
      map.current = null
      marker.current = null
    }
  }, [])

  // recorrido: línea completa tenue, tramo bus → parada marcado y paradas del tramo como puntos.
  // Leaflet mete el texto del tooltip como HTML: los nombres de la EMT se escapan.
  useEffect(() => {
    const layer = routeLayer.current
    if (!layer) return
    layer.clearLayers()
    if (!route) return
    const pts = (a: number, b: number) =>
      route.stops.slice(a, b).flatMap((s): L.LatLngTuple[] => (s.pos ? [[s.pos.lat, s.pos.lon]] : []))
    L.polyline(pts(0, route.stops.length), ROUTE_LINE).addTo(layer)
    if (route.busIdx >= 0) L.polyline(pts(route.busIdx, route.userIdx + 1), AHEAD_LINE).addTo(layer)
    route.stops.slice(from, to).forEach((s, i) => {
      const idx = from + i
      if (!s.pos || idx === route.userIdx) return
      L.circleMarker([s.pos.lat, s.pos.lon], idx <= route.busIdx ? PASSED_DOT : STOP_DOT)
        .bindTooltip(escapeHtml(s.name), { direction: 'top', offset: [0, -6] })
        .addTo(layer)
    })
    if (userPos) {
      L.circleMarker([userPos.lat, userPos.lon], USER_DOT)
        .bindTooltip('Tu parada', { direction: 'top', offset: [0, -10], permanent: true, className: 'live-map-stop-label' })
        .addTo(layer)
    }
  }, [route, from, to, userPos])

  // marcador del bus: al llegar una posición nueva se desliza hasta ella en vez de saltar
  useEffect(() => {
    const m = map.current
    if (!m) return
    if (busLat === undefined || busLon === undefined) {
      cancelAnimationFrame(raf.current)
      marker.current?.remove()
      marker.current = null
      return
    }
    const target = L.latLng(busLat, busLon)
    if (!marker.current) {
      marker.current = L.marker(target, { icon: busIcon(line, estimated), keyboard: false, interactive: false, zIndexOffset: 1000 }).addTo(m)
      return
    }
    const mk = marker.current
    mk.setIcon(busIcon(line, estimated))
    cancelAnimationFrame(raf.current)
    const start = mk.getLatLng()
    if (reducedMotion() || start.equals(target)) {
      mk.setLatLng(target)
      return
    }
    const t0 = performance.now()
    const step = (t: number) => {
      const k = easeInOut(Math.min(1, (t - t0) / ANIM_MS))
      mk.setLatLng([start.lat + (target.lat - start.lat) * k, start.lng + (target.lng - start.lng) * k])
      if (k < 1) raf.current = requestAnimationFrame(step)
    }
    raf.current = requestAnimationFrame(step)
  }, [busLat, busLon, line, estimated])

  // encuadre inicial: que se vean el bus y la parada del usuario
  useEffect(() => {
    const m = map.current
    if (!m || framed.current === 'done' || userMoved.current) return
    const points = [busLat !== undefined && busLon !== undefined ? L.latLng(busLat, busLon) : null, userPos ? L.latLng(userPos.lat, userPos.lon) : null]
      .filter((p): p is L.LatLng => p !== null)
    if (points.length === 2) {
      m.fitBounds(L.latLngBounds(points), { padding: FIT_PADDING, maxZoom: FIT_MAX_ZOOM })
      framed.current = 'done'
    } else if (points.length === 1 && framed.current === 'none') {
      m.setView(points[0], FOCUS_ZOOM)
      framed.current = 'partial'
    }
  }, [busLat, busLon, userPos])

  const recenter = () => {
    const m = map.current
    if (!m || busLat === undefined || busLon === undefined) return
    buzz()
    m.setView([busLat, busLon], Math.max(m.getZoom(), FOCUS_ZOOM))
  }

  return (
    <div className="live-map">
      {/* isolation: los z-index de Leaflet (hasta 1000) no deben salirse de la hoja */}
      <div ref={el} className="live-map-canvas" role="application" aria-label={`Mapa en vivo de la línea ${line}`} style={{ height: '100%', position: 'relative', isolation: 'isolate', zIndex: 0 }} />
      {note && <p className={`live-map-note ${estimated ? 'is-estimated' : ''}`} role="status">{note}</p>}
      {bus && (
        <button type="button" className="live-map-recenter" aria-label="Centrar en el autobús" onClick={recenter}>
          <Icon d={I.bus} size={22} />
        </button>
      )}
    </div>
  )
}
