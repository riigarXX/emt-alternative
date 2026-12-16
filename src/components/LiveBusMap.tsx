// Mapa del recorrido con el bus en vivo (Leaflet). Se carga en diferido desde la hoja de recorrido.
import { useEffect, useRef, useState } from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { buzz } from '../lib/format'
import { SOL } from '../lib/logic'
import type { LatLon, RouteInfo } from '../lib/types'
import { Icon, I } from './Icon'
import { escapeHtml, TILE_OPTIONS, TILES } from './mapShared'

const ANIM_MS = 1000
const FOCUS_ZOOM = 16
const PAD = 48
const FIT_PADDING: L.PointTuple = [PAD, PAD]
const FIT_MAX_ZOOM = 17
const ZOOM_IN_STEP = 1 // se acerca solo cuando el encuadre ideal está más de este nivel por encima
const MAP_KEYS = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', '+', '-', '=', '_'])

// Polilíneas y paradas se pintan en SVG/canvas: sus colores no pueden venir del CSS.
// Misma paleta que styles.css: azul de sistema iOS (--accent), etiqueta oscura (--map-ink) y gris de lo ya recorrido.
const ROUTE_LINE: L.PolylineOptions = { color: '#007aff', weight: 4, opacity: 0.28, interactive: false, lineCap: 'round', lineJoin: 'round' }
const AHEAD_LINE: L.PolylineOptions = { color: '#007aff', weight: 6, opacity: 0.95, interactive: false, lineCap: 'round', lineJoin: 'round' }
const STOP_DOT: L.CircleMarkerOptions = { radius: 5, color: '#007aff', weight: 3, fillColor: '#fff', fillOpacity: 1, interactive: false }
const PASSED_DOT: L.CircleMarkerOptions = { ...STOP_DOT, color: '#aeaeb2' }
const USER_DOT: L.CircleMarkerOptions = { radius: 9, color: '#fff', weight: 3, fillColor: '#1c1c1e', fillOpacity: 1, interactive: false }

export interface BusOnMap {
  pos: LatLon
  estimated: boolean // no es el GPS: punto del recorrido a la distancia que da la EMT (o parada aproximada)
}

interface Props {
  route: RouteInfo | null
  from: number // tramo del recorrido que se dibuja con paradas
  to: number
  line: string
  bus: BusOnMap | null
  note: string // de dónde sale la posición (GPS o estimada)
}

const busIcon = (line: string, estimated: boolean) =>
  L.divIcon({
    className: 'live-bus-icon',
    // tamaño 0: el contenido se centra con CSS y así el ancho se adapta a la etiqueta de la línea
    iconSize: [0, 0],
    html: `<span class="live-bus${estimated ? ' is-estimated' : ''}"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${I.bus}"/></svg><b>${escapeHtml(line)}</b></span>`,
  })

const reducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

const easeInOut = (k: number) => (k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2)
const linear = (k: number) => k
// Entre refrescos el bus avanza un poco cada segundo: a ritmo constante, sin acelerar y frenar en cada paso.
const SMALL_MOVE_M = 40

const stopPoints = (route: RouteInfo, a: number, b: number) =>
  route.stops.slice(Math.max(0, a), b).flatMap((s): L.LatLngTuple[] => (s.pos ? [[s.pos.lat, s.pos.lon]] : []))

// Seguimiento automático: 'both' → bus y parada a la vista; 'bus' → solo el bus; 'off' → el usuario manda.
type Follow = 'both' | 'bus' | 'off'

interface Targets {
  bus: L.LatLng | null
  user: L.LatLng | null
}

// Encuadra solo si hace falta (force, algo fuera de la vista con margen o demasiado alejado), para no
// dar saltos en cada refresco.
function frameView(m: L.Map, follow: Follow, { bus, user }: Targets, force: boolean, animate: boolean) {
  if (follow === 'off') return
  const size = m.getSize()
  if (size.x <= 2 * PAD || size.y <= 2 * PAD) return // contenedor aún sin tamaño real
  const targets = (follow === 'bus' ? [bus] : [bus, user]).filter((p): p is L.LatLng => p !== null)
  if (!targets.length) return
  const inner = L.latLngBounds(m.containerPointToLatLng([PAD, PAD]), m.containerPointToLatLng([size.x - PAD, size.y - PAD]))
  const visible = targets.every((p) => inner.contains(p))
  if (targets.length === 1) {
    if (force || !visible) m.setView(targets[0], Math.max(m.getZoom(), FOCUS_ZOOM), { animate })
    return
  }
  const bounds = L.latLngBounds(targets)
  const ideal = Math.min(m.getBoundsZoom(bounds, false, L.point(2 * PAD, 2 * PAD)), FIT_MAX_ZOOM)
  if (force || !visible || ideal > m.getZoom() + ZOOM_IN_STEP) {
    m.fitBounds(bounds, { padding: FIT_PADDING, maxZoom: FIT_MAX_ZOOM, animate })
  }
}

export default function LiveBusMap({ route, from, to, line, bus, note }: Props) {
  const el = useRef<HTMLDivElement>(null)
  const map = useRef<L.Map | null>(null)
  const routeLayer = useRef<L.LayerGroup | null>(null)
  const marker = useRef<L.Marker | null>(null)
  const aheadLine = useRef<L.Polyline | null>(null)
  const raf = useRef(0)
  const iconKey = useRef('')
  const [follow, setFollowState] = useState<Follow>('both')
  const followRef = useRef<Follow>('both')
  const setFollow = (f: Follow) => {
    followRef.current = f
    setFollowState(f)
  }

  const busLat = bus?.pos.lat
  const busLon = bus?.pos.lon
  const estimated = Boolean(bus?.estimated)
  const userPos = route?.stops[route.userIdx]?.pos ?? null
  const userLat = userPos?.lat
  const userLon = userPos?.lon
  // últimos puntos a encuadrar, para los manejadores de Leaflet y del ResizeObserver
  const targets = useRef<Targets>({ bus: null, user: null })
  targets.current = {
    bus: busLat !== undefined && busLon !== undefined ? L.latLng(busLat, busLon) : null,
    user: userLat !== undefined && userLon !== undefined ? L.latLng(userLat, userLon) : null,
  }

  useEffect(() => {
    const node = el.current
    if (!node) return
    const m = L.map(node, { zoomControl: false, attributionControl: false }).setView([SOL.lat, SOL.lon], 14)
    L.control.attribution({ position: 'topright' }).addTo(m)
    L.tileLayer(TILES, TILE_OPTIONS).addTo(m)
    routeLayer.current = L.layerGroup().addTo(m)
    // si el usuario mueve o acerca el mapa (arrastre, pellizco, doble toque, rueda o teclado), ya no se
    // le reencuadra solo. Los zoomstart de Leaflet no distinguen usuario de código: se miran los gestos.
    const stopFollowing = () => { if (followRef.current !== 'off') setFollow('off') }
    const onTouch = (e: TouchEvent) => { if (e.touches.length > 1) stopFollowing() }
    const onKey = (e: KeyboardEvent) => { if (MAP_KEYS.has(e.key)) stopFollowing() }
    m.on('dragstart dblclick', stopFollowing)
    node.addEventListener('touchstart', onTouch, { passive: true })
    node.addEventListener('wheel', stopFollowing, { passive: true })
    node.addEventListener('keydown', onKey)

    // la hoja entra animada: el tamaño real del contenedor llega después; al cambiar se vuelve a encuadrar
    const resize = window.ResizeObserver && new ResizeObserver(() => {
      m.invalidateSize()
      frameView(m, followRef.current, targets.current, true, false)
    })
    resize?.observe(node)
    map.current = m
    return () => {
      cancelAnimationFrame(raf.current)
      resize?.disconnect()
      node.removeEventListener('touchstart', onTouch)
      node.removeEventListener('wheel', stopFollowing)
      node.removeEventListener('keydown', onKey)
      m.remove()
      map.current = null
      marker.current = null
      aheadLine.current = null
    }
  }, [])

  // recorrido: línea completa tenue, tramo bus → parada marcado y paradas del tramo como puntos.
  // Leaflet mete el texto del tooltip como HTML: los nombres de la EMT se escapan.
  useEffect(() => {
    const layer = routeLayer.current
    if (!layer) return
    layer.clearLayers()
    aheadLine.current = null
    if (!route) return
    L.polyline(stopPoints(route, 0, route.stops.length), ROUTE_LINE).addTo(layer)
    if (route.busIdx >= 0) aheadLine.current = L.polyline([], AHEAD_LINE).addTo(layer)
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

  // tramo que le queda al bus: arranca en el propio bus (está en el tramo que sigue a busIdx), no en la
  // última parada que ha pasado
  useEffect(() => {
    const ahead = aheadLine.current
    if (!ahead || !route) return
    const has = busLat !== undefined && busLon !== undefined
    const head: L.LatLngTuple[] = has ? [[busLat, busLon]] : []
    ahead.setLatLngs([...head, ...stopPoints(route, has ? route.busIdx + 1 : route.busIdx, route.userIdx + 1)])
  }, [route, busLat, busLon])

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
    const key = `${line}|${estimated}`
    if (!marker.current) {
      marker.current = L.marker(target, { icon: busIcon(line, estimated), keyboard: false, interactive: false, zIndexOffset: 1000 }).addTo(m)
      iconKey.current = key
      return
    }
    const mk = marker.current
    // la posición cambia cada segundo: el icono solo se rehace si cambia lo que enseña
    if (iconKey.current !== key) {
      mk.setIcon(busIcon(line, estimated))
      iconKey.current = key
    }
    cancelAnimationFrame(raf.current)
    const start = mk.getLatLng()
    if (reducedMotion() || start.equals(target)) {
      mk.setLatLng(target)
      return
    }
    const ease = start.distanceTo(target) < SMALL_MOVE_M ? linear : easeInOut
    const t0 = performance.now()
    const step = (t: number) => {
      const k = ease(Math.min(1, (t - t0) / ANIM_MS))
      mk.setLatLng([start.lat + (target.lat - start.lat) * k, start.lng + (target.lng - start.lng) * k])
      if (k < 1) raf.current = requestAnimationFrame(step)
    }
    raf.current = requestAnimationFrame(step)
  }, [busLat, busLon, line, estimated])

  // mientras el usuario no toque el mapa, el bus (y la parada) siguen a la vista según llegan posiciones
  useEffect(() => {
    const m = map.current
    if (m) frameView(m, followRef.current, targets.current, false, !reducedMotion())
  }, [busLat, busLon, userLat, userLon])

  // siguiendo bus y parada, el botón centra solo el bus; en cualquier otro caso vuelve a enseñar los dos
  const overview = follow !== 'both' && userPos !== null
  const recenter = () => {
    const m = map.current
    if (!m) return
    buzz()
    const next: Follow = overview ? 'both' : 'bus'
    setFollow(next)
    frameView(m, next, targets.current, true, !reducedMotion())
  }

  return (
    <div className="live-map">
      {/* isolation: los z-index de Leaflet (hasta 1000) no deben salirse de la hoja */}
      <div ref={el} className="live-map-canvas" role="application" aria-label={`Mapa en vivo de la línea ${line}`} style={{ height: '100%', position: 'relative', isolation: 'isolate', zIndex: 0 }} />
      {note && <p className={`live-map-note ${estimated ? 'is-estimated' : ''}`} role="status">{note}</p>}
      {bus && (
        <button type="button" className="live-map-recenter" aria-label={overview ? 'Ver autobús y parada' : 'Centrar en el autobús'} onClick={recenter}>
          <Icon d={overview ? I.map : I.bus} size={22} />
        </button>
      )}
    </div>
  )
}
