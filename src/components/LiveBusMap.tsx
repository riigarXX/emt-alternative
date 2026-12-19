// Mapa del recorrido con el bus en vivo (Leaflet). Se carga en diferido desde la hoja de recorrido.
import { useEffect, useRef, useState } from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { busHeading } from '../lib/busPosition'
import { buzz, lineKind } from '../lib/format'
import { SOL } from '../lib/logic'
import type { LatLon, RouteInfo } from '../lib/types'
import type { Bus3D, Bus3DOptions } from './bus3d'
import { Icon, I } from './Icon'
import {
  BURST_ICON, BURST_LABEL_OFFSET, escapeHtml, PASSED_MARK, ROUTE_CASING, ROUTE_DASHED, ROUTE_RED, STOP_MARK, TILE_OPTIONS, TILES,
} from './mapShared'

const ANIM_MS = 1000
const FOCUS_ZOOM = 16
const PAD = 48
const FIT_PADDING: L.PointTuple = [PAD, PAD]
const FIT_MAX_ZOOM = 17
const ZOOM_IN_STEP = 1 // se acerca solo cuando el encuadre ideal está más de este nivel por encima
const MAP_KEYS = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', '+', '-', '=', '_'])

// Estilo de cómic compartido (mapShared): recorrido completo gris a guiones, tramo pendiente rojo con
// contorno negro, paradas blancas con borde negro y la tuya como estallido.
const STOP_DOT: L.CircleMarkerOptions = { ...STOP_MARK, radius: 5 }

type Bus3DModule = typeof import('./bus3d')

export interface BusOnMap {
  pos: LatLon
  idx: number // última parada pasada (-1 si no se sabe): da el tramo y con él hacia dónde mira el bus
  estimated: boolean // no es el GPS: punto del recorrido a la distancia que da la EMT (o parada aproximada)
}

interface Props {
  route: RouteInfo | null
  from: number // tramo del recorrido que se dibuja con paradas
  to: number
  line: string
  bus: BusOnMap | null
  note: string // de dónde sale la posición (GPS o estimada)
  uncertain?: boolean // posición en duda (p. ej. esperando en cabecera): el encuadre automático no sigue al bus
  flat?: boolean // ajuste "Bus plano": siempre el icono 2D y sin descargar three.js
}

const busIcon = (line: string, estimated: boolean) =>
  L.divIcon({
    className: 'live-bus-icon',
    // tamaño 0: el contenido se centra con CSS y así el ancho se adapta a la etiqueta de la línea
    iconSize: [0, 0],
    html: `<span class="live-bus${estimated ? ' is-estimated' : ''}"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${I.bus}"/></svg><b>${escapeHtml(line)}</b></span>`,
  })

const REDUCED_MOTION = '(prefers-reduced-motion: reduce)'
const reducedMotion = () => Boolean(window.matchMedia?.(REDUCED_MOTION).matches)

// El bus 3D es mayor que la etiqueta 2D: el encuadre deja al menos medio marcador más este margen.
const BUS3D_MARGIN = 12
// Tras el último desplazamiento el bus 3D sigue «en marcha» este rato: entre refrescos avanza cada
// segundo y no debe parar y arrancar en cada paso.
const STILL_AFTER_MS = ANIM_MS + 1500

// Bus 3D sobre el icono del marcador: un div cuadrado vacío cuyo centro es el punto del bus.
// null si no hay WebGL o falla al montarse: el llamador vuelve al icono 2D.
function mountBus3D(mk: L.Marker, mod: Bus3DModule, o: Bus3DOptions): Bus3D | null {
  const s = mod.BUS3D_SIZE
  mk.setIcon(L.divIcon({
    className: 'live-bus3d-icon',
    iconSize: [s, s],
    iconAnchor: [s / 2, s / 2],
    html: `<div class="bus3d" style="width:${s}px;height:${s}px"></div>`,
  }))
  const box = mk.getElement()?.querySelector<HTMLElement>('.bus3d')
  try {
    return box ? mod.createBus3D(box, o) : null
  } catch {
    return null
  }
}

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
function frameView(m: L.Map, follow: Follow, { bus, user }: Targets, force: boolean, animate: boolean, pad = PAD) {
  if (follow === 'off') return
  const size = m.getSize()
  if (size.x <= 2 * pad || size.y <= 2 * pad) return // contenedor aún sin tamaño real
  const targets = (follow === 'bus' ? [bus] : [bus, user]).filter((p): p is L.LatLng => p !== null)
  if (!targets.length) return
  const inner = L.latLngBounds(m.containerPointToLatLng([pad, pad]), m.containerPointToLatLng([size.x - pad, size.y - pad]))
  const visible = targets.every((p) => inner.contains(p))
  if (targets.length === 1) {
    if (force || !visible) m.setView(targets[0], Math.max(m.getZoom(), FOCUS_ZOOM), { animate })
    return
  }
  const bounds = L.latLngBounds(targets)
  const ideal = Math.min(m.getBoundsZoom(bounds, false, L.point(2 * pad, 2 * pad)), FIT_MAX_ZOOM)
  if (force || !visible || ideal > m.getZoom() + ZOOM_IN_STEP) {
    m.fitBounds(bounds, { padding: pad === PAD ? FIT_PADDING : [pad, pad], maxZoom: FIT_MAX_ZOOM, animate })
  }
}

export default function LiveBusMap({ route, from, to, line, bus, note, uncertain = false, flat = false }: Props) {
  const el = useRef<HTMLDivElement>(null)
  const map = useRef<L.Map | null>(null)
  const routeLayer = useRef<L.LayerGroup | null>(null)
  const marker = useRef<L.Marker | null>(null)
  const aheadLine = useRef<L.Polyline | null>(null)
  const aheadCasing = useRef<L.Polyline | null>(null) // contorno negro del tramo pendiente, mismos puntos
  const raf = useRef(0)
  const iconKey = useRef('')
  // bus 3D: el módulo (three.js) se pide aparte; hasta que llega, o sin WebGL, se queda el icono 2D
  const [bus3dModule, setBus3dModule] = useState<Bus3DModule | null>(null)
  const bus3d = useRef<Bus3D | null>(null)
  const no3D = useRef(false)
  const moving = useRef(false)
  const stillTimer = useRef(0)
  const heading = useRef(0)
  const lastPos = useRef<LatLon | null>(null)
  const pad = useRef(PAD) // margen del encuadre según el tamaño del marcador
  const [calm, setCalm] = useState(reducedMotion)
  const [follow, setFollowState] = useState<Follow>('both')
  const followRef = useRef<Follow>('both')
  const setFollow = (f: Follow) => {
    followRef.current = f
    setFollowState(f)
  }

  const busLat = bus?.pos.lat
  const busLon = bus?.pos.lon
  const busIdx = bus?.idx ?? -1
  const estimated = Boolean(bus?.estimated)
  const userPos = route?.stops[route.userIdx]?.pos ?? null
  const userLat = userPos?.lat
  const userLon = userPos?.lon
  // últimos puntos a encuadrar, para los manejadores de Leaflet y del ResizeObserver
  // (un bus con la posición en duda no se persigue solo: únicamente al pedirlo con el botón)
  const busPoint = busLat !== undefined && busLon !== undefined ? L.latLng(busLat, busLon) : null
  const targets = useRef<Targets>({ bus: null, user: null })
  targets.current = {
    bus: uncertain ? null : busPoint,
    user: userLat !== undefined && userLon !== undefined ? L.latLng(userLat, userLon) : null,
  }

  const setMoving = (v: boolean) => {
    if (moving.current === v) return
    moving.current = v
    bus3d.current?.setMoving(v)
  }
  const markMoving = () => {
    setMoving(true)
    window.clearTimeout(stillTimer.current)
    stillTimer.current = window.setTimeout(() => setMoving(false), STILL_AFTER_MS)
  }
  const drop3D = () => {
    window.clearTimeout(stillTimer.current)
    moving.current = false
    bus3d.current?.dispose()
    bus3d.current = null
    pad.current = PAD
  }
  // con el módulo ya cargado, el marcador pasa a 3D; si no se puede montar, vuelve al icono 2D y no se
  // reintenta
  const attach3D = (mk: L.Marker) => {
    if (!bus3dModule || no3D.current || bus3d.current) return
    const b = mountBus3D(mk, bus3dModule, { line, kind: lineKind(line), heading: heading.current, estimated, reducedMotion: calm })
    if (!b) {
      no3D.current = true
      mk.setIcon(busIcon(line, estimated))
      iconKey.current = `${line}|${estimated}`
      return
    }
    bus3d.current = b
    b.setMoving(moving.current)
    pad.current = Math.max(PAD, bus3dModule.BUS3D_SIZE / 2 + BUS3D_MARGIN)
  }

  useEffect(() => {
    if (flat) {
      setBus3dModule(null)
      if (bus3d.current) {
        drop3D()
        marker.current?.setIcon(busIcon(line, estimated))
        iconKey.current = `${line}|${estimated}`
      }
      return
    }
    let alive = true
    import('./bus3d').then((mod) => { if (alive) setBus3dModule(mod) }, () => {})
    return () => { alive = false }
  }, [flat])

  useEffect(() => {
    const mq = window.matchMedia?.(REDUCED_MOTION)
    if (!mq) return
    const onChange = () => setCalm(mq.matches)
    onChange()
    mq.addEventListener?.('change', onChange)
    return () => mq.removeEventListener?.('change', onChange)
  }, [])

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

    // la hoja entra animada: el tamaño real del contenedor llega después; al cambiar se vuelve a encuadrar.
    // Oculta (la cuenta atrás tapa la hoja) mide 0: no se toca, y al volver solo se recoloca, sin forzar
    // el encuadre, para que el usuario encuentre el mapa como lo dejó.
    let sized = false
    let away = false
    const resize = window.ResizeObserver && new ResizeObserver(() => {
      if (!node.offsetWidth || !node.offsetHeight) {
        away = sized
        return
      }
      m.invalidateSize()
      frameView(m, followRef.current, targets.current, !away, false, pad.current)
      sized = true
      away = false
    })
    resize?.observe(node)
    map.current = m
    return () => {
      cancelAnimationFrame(raf.current)
      drop3D()
      resize?.disconnect()
      node.removeEventListener('touchstart', onTouch)
      node.removeEventListener('wheel', stopFollowing)
      node.removeEventListener('keydown', onKey)
      m.remove()
      map.current = null
      marker.current = null
      aheadLine.current = null
      aheadCasing.current = null
    }
  }, [])

  // recorrido: línea completa tenue, tramo bus → parada marcado y paradas del tramo como puntos.
  // Leaflet mete el texto del tooltip como HTML: los nombres de la EMT se escapan.
  useEffect(() => {
    const layer = routeLayer.current
    if (!layer) return
    layer.clearLayers()
    aheadLine.current = null
    aheadCasing.current = null
    if (!route) return
    L.polyline(stopPoints(route, 0, route.stops.length), ROUTE_DASHED).addTo(layer)
    if (route.busIdx >= 0) {
      aheadCasing.current = L.polyline([], ROUTE_CASING).addTo(layer)
      aheadLine.current = L.polyline([], ROUTE_RED).addTo(layer)
    }
    route.stops.slice(from, to).forEach((s, i) => {
      const idx = from + i
      if (!s.pos || idx === route.userIdx) return
      L.circleMarker([s.pos.lat, s.pos.lon], idx <= route.busIdx ? PASSED_MARK : STOP_DOT)
        .bindTooltip(escapeHtml(s.name), { direction: 'top', offset: [0, -6] })
        .addTo(layer)
    })
    if (userPos) {
      L.marker([userPos.lat, userPos.lon], { icon: BURST_ICON, interactive: false, keyboard: false })
        .bindTooltip('Tu parada', { direction: 'top', offset: BURST_LABEL_OFFSET, permanent: true, className: 'live-map-stop-label' })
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
    const pts = [...head, ...stopPoints(route, has ? route.busIdx + 1 : route.busIdx, route.userIdx + 1)]
    ahead.setLatLngs(pts)
    aheadCasing.current?.setLatLngs(pts)
  }, [route, busLat, busLon])

  // rumbo del bus 3D: hacia la siguiente parada del recorrido; si no lo da, se queda el último
  useEffect(() => {
    if (!route || busLat === undefined || busLon === undefined) {
      lastPos.current = null
      return
    }
    const pos = { lat: busLat, lon: busLon }
    const h = busHeading(route.stops, route.userIdx, { pos, idx: busIdx }, lastPos.current)
    lastPos.current = pos
    if (h === null) return
    heading.current = h
    bus3d.current?.update({ heading: h })
  }, [route, busLat, busLon, busIdx])

  // marcador del bus: al llegar una posición nueva se desliza hasta ella en vez de saltar
  useEffect(() => {
    const m = map.current
    if (!m) return
    if (busLat === undefined || busLon === undefined) {
      cancelAnimationFrame(raf.current)
      drop3D()
      marker.current?.remove()
      marker.current = null
      return
    }
    const target = L.latLng(busLat, busLon)
    const key = `${line}|${estimated}`
    if (!marker.current) {
      const created = L.marker(target, { icon: busIcon(line, estimated), keyboard: false, interactive: false, zIndexOffset: 1000 }).addTo(m)
      marker.current = created
      iconKey.current = key
      attach3D(created)
      return
    }
    const mk = marker.current
    // la posición cambia cada segundo: el icono 2D solo se rehace si cambia lo que enseña. El 3D no se
    // rehace nunca (perdería su contexto WebGL): sus cambios van por update
    if (!bus3d.current && iconKey.current !== key) {
      mk.setIcon(busIcon(line, estimated))
      iconKey.current = key
    }
    cancelAnimationFrame(raf.current)
    const start = mk.getLatLng()
    if (start.equals(target)) return
    markMoving()
    if (reducedMotion()) {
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

  // el módulo 3D llega cuando el marcador ya puede estar puesto: se monta sobre él
  useEffect(() => {
    if (marker.current) attach3D(marker.current)
  }, [bus3dModule])

  useEffect(() => {
    bus3d.current?.update({ line, kind: lineKind(line), estimated, reducedMotion: calm })
  }, [line, estimated, calm])

  // mientras el usuario no toque el mapa, el bus (y la parada) siguen a la vista según llegan posiciones
  useEffect(() => {
    const m = map.current
    if (m) frameView(m, followRef.current, targets.current, false, !reducedMotion(), pad.current)
  }, [busLat, busLon, userLat, userLon, uncertain])

  // siguiendo bus y parada, el botón centra solo el bus; en cualquier otro caso vuelve a enseñar los dos
  const overview = follow !== 'both' && userPos !== null
  const recenter = () => {
    const m = map.current
    if (!m) return
    buzz()
    const next: Follow = overview ? 'both' : 'bus'
    setFollow(next)
    frameView(m, next, { ...targets.current, bus: busPoint }, true, !reducedMotion(), pad.current)
  }

  return (
    <div className="live-map">
      {/* isolation: los z-index de Leaflet (hasta 1000) no deben salirse de la hoja */}
      <div ref={el} className="live-map-canvas" role="application" aria-label={`Mapa en vivo de la línea ${line}`} style={{ height: '100%', position: 'relative', isolation: 'isolate', zIndex: 0 }} />
      {note && <p className={`live-map-note ${estimated || uncertain ? 'is-estimated' : ''}`} role="status">{note}</p>}
      {bus && (
        <button type="button" className="live-map-recenter" aria-label={overview ? 'Ver autobús y parada' : 'Centrar en el autobús'} onClick={recenter}>
          <Icon d={overview ? I.map : I.bus} size={22} />
        </button>
      )}
    </div>
  )
}
