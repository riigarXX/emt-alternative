// Cliente de la API de la EMT de Madrid a través de nuestro proxy (/api/emt/*).
// Las credenciales viven solo en el servidor (variables de entorno).
import { haversine, projectOnSegment, validPoint } from './geo'
import { parseIncidents } from './incidents'
import type {
  Arrival,
  EmtArrivesData,
  EmtEnvelope,
  EmtGeometry,
  EmtLineStopsData,
  EmtStopListItem,
  LatLon,
  LineArrivals,
  RouteInfo,
  RouteStop,
  Stop,
  StopArrivals,
} from './types'

const TIMEOUT_MS = 12000
const STOPS_TIMEOUT_MS = 45000 // el listado completo pesa bastante más
// El proxy cachea listado y recorridos en la CDN: se sube al cambiar lo que devuelve para una misma ruta.
const API_VERSION = 2

class EmtTimeout extends Error {}

// El JSON externo se tipa con interfaces parciales: cada campo se comprueba al usarlo.
async function emt<T>(path: string, body?: unknown, timeout = TIMEOUT_MS): Promise<EmtEnvelope<T>> {
  // AbortController en vez de AbortSignal.timeout, que falta en iOS < 16
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), timeout)
  try {
    const res = await fetch(`/api/emt${path}`, {
      method: body ? 'POST' : 'GET',
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
      signal: ctrl.signal,
    })
    const json = (await res.json().catch(() => null)) as EmtEnvelope<T> | null
    if (ctrl.signal.aborted) throw new Error()
    if (!res.ok) throw new Error(json?.error || json?.description || `Error ${res.status} al consultar la EMT`)
    if (!json) throw new Error('Respuesta no válida del servidor')
    return json
  } catch (e) {
    if (ctrl.signal.aborted) throw new EmtTimeout('La EMT tarda demasiado en responder')
    throw e
  } finally {
    clearTimeout(timer)
  }
}

/* ---------- utilidades ---------- */
export const norm = (s: unknown): string =>
  String(s ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()

// GeoJSON: [lon, lat]. validPoint descarta los [0, 0] que la EMT manda a veces.
const coords = (s: { geometry?: EmtGeometry }): LatLon | null => validPoint(s.geometry?.coordinates)

/* ---------- paradas (buscador) ---------- */
const STOPS_CACHE = 'bus.stops.v3'
let stopsMem: Stop[] | null = null
let stopsPending: Promise<Stop[]> | null = null

// Buscar y Mapa comparten la descarga: cambiar de pestaña a medias no la repite.
export function getStops(): Promise<Stop[]> {
  if (stopsMem) return Promise.resolve(stopsMem)
  stopsPending ||= loadStops().finally(() => { stopsPending = null })
  return stopsPending
}

async function loadStops(): Promise<Stop[]> {
  try {
    localStorage.removeItem('bus.stops.v2') // tenía códigos internos y ocupa sitio que necesita la nueva
    const cached = JSON.parse(localStorage.getItem(STOPS_CACHE) ?? 'null') as { t: number; list?: Stop[] } | null
    if (cached?.list?.length && Date.now() - cached.t < 7 * 864e5) return (stopsMem = cached.list)
  } catch {}
  const json = await emt<EmtStopListItem[]>(`/v1/transport/busemtmad/stops/list/?v=${API_VERSION}`, undefined, STOPS_TIMEOUT_MS)
  const list: Stop[] = (json.data || []).map((s) => {
    const p = coords(s)
    return {
      id: String(s.node ?? s.stopId ?? s.stop),
      name: s.name ?? '',
      lat: p?.lat,
      lon: p?.lon,
      lines: (s.dataLine || s.lines || [])
        .map((l) => (typeof l === 'string' ? l : l.label || l.line))
        .filter((l): l is string => Boolean(l)),
    }
  })
  stopsMem = list
  try {
    localStorage.setItem(STOPS_CACHE, JSON.stringify({ t: Date.now(), list }))
  } catch {} // si no cabe en localStorage, se descargará de nuevo en la próxima sesión
  return list
}

const normNames = new WeakMap<Stop, string>()
const normName = (s: Stop) => {
  let n = normNames.get(s)
  if (n === undefined) normNames.set(s, (n = norm(s.name)))
  return n
}

export function searchStops(list: Stop[], q: string, limit = 40): Stop[] {
  const t = norm(q).trim()
  if (!t) return []
  if (/^\d+$/.test(t)) {
    const exact = list.filter((s) => s.id === t)
    const pref = list.filter((s) => s.id !== t && s.id.startsWith(t))
    return [...exact, ...pref].slice(0, limit)
  }
  const words = t.split(/\s+/)
  return list.filter((s) => words.every((w) => normName(s).includes(w))).slice(0, limit)
}

/* ---------- tiempos de llegada ---------- */
const arrives = (stopId: string, incidences: boolean) =>
  emt<EmtArrivesData>(`/v2/transport/busemtmad/stops/${stopId}/arrives/`, {
    cultureInfo: 'ES',
    Text_StopRequired_YN: 'N',
    Text_EstimationsRequired_YN: 'Y',
    Text_IncidencesRequired_YN: incidences ? 'Y' : 'N',
  })

// Si una petición con incidencias falla y la misma sin ellas funciona, se dejan de pedir un rato:
// los tiempos importan más que las incidencias.
const INCIDENCES_PAUSE_MS = 10 * 60 * 1000
let incidencesOffUntil = 0

// Devuelve { [linea]: [{ eta, dist, bus, dest, pos }, ...] } con los 2 próximos buses por línea.
// Sin incidencias: es lo que usa el aviso de llegada (y la función push-alerts, con la misma petición).
export async function getArrivals(stopId: string): Promise<LineArrivals> {
  return toLineArrivals(await arrives(stopId, false))
}

// Tiempos e incidencias de la parada. `knownLines` (las líneas de la parada) ayuda a reconocer en los
// títulos a qué líneas afecta cada incidencia; se completan con las que traen llegadas.
export async function getStopArrivals(stopId: string, knownLines: string[] = []): Promise<StopArrivals> {
  let json: EmtEnvelope<EmtArrivesData>
  if (Date.now() >= incidencesOffUntil) {
    try {
      json = await arrives(stopId, true)
    } catch (e) {
      if (e instanceof EmtTimeout) throw e
      json = await arrives(stopId, false)
      incidencesOffUntil = Date.now() + INCIDENCES_PAUSE_MS
    }
  } else {
    json = await arrives(stopId, false)
  }
  const lines = toLineArrivals(json)
  const known = [...new Set([...knownLines, ...Object.keys(lines)])]
  return { lines, incidents: parseIncidents(json.data?.[0], known) }
}

function toLineArrivals(json: EmtEnvelope<EmtArrivesData>): LineArrivals {
  const raw = json.data?.[0]?.Arrive || []
  const byLine: LineArrivals = {}
  for (const a of raw) {
    const bus = typeof a.bus === 'number' || typeof a.bus === 'string' ? a.bus : undefined
    const arrival: Arrival = {
      eta: Number(a.estimateArrive),
      dist: Number(a.DistanceBus),
      bus,
      dest: typeof a.destination === 'string' ? a.destination : '',
      pos: validPoint(a.geometry?.coordinates),
    }
    ;(byLine[String(a.line)] ||= []).push(arrival)
  }
  for (const k of Object.keys(byLine)) {
    byLine[k] = byLine[k].sort((x, y) => x.eta - y.eta).slice(0, 2)
  }
  return byLine
}

/* ---------- recorrido de la línea ---------- */
const routeCache = new Map<string, RouteStop[]>()

// Lo ya descargado, para pintar al instante al volver a una vista de línea.
export const cachedLineStops = (line: string, dir: 1 | 2): RouteStop[] | undefined => routeCache.get(`${line}/${dir}`)

export async function lineStops(line: string, dir: 1 | 2): Promise<RouteStop[]> {
  const key = `${line}/${dir}`
  const hit = routeCache.get(key)
  if (hit) return hit
  const json = await emt<EmtLineStopsData>(`/v1/transport/busemtmad/lines/${line}/stops/${dir}/?v=${API_VERSION}`)
  const d = json.data
  const arr = (Array.isArray(d) ? d[0]?.stops || d : d?.stops) || []
  const stops = arr.map((s) => ({
    id: String(s.stop ?? s.node ?? s.stopId),
    name: s.name ?? '',
    pos: coords(s),
  }))
  if (stops.length) routeCache.set(key, stops)
  return stops
}

// Datos del bus que ayudan a situarlo en el recorrido (todos opcionales).
export interface BusHint {
  dist?: number // metros hasta la parada (DistanceBus)
  pos?: LatLon | null // GPS
  dest?: string // destino que anuncia el bus
}

const MAX_OFF_ROUTE_M = 400 // GPS más lejos del recorrido: no sirve para situar el bus
const NEAR_TIE_M = 80 // tramos casi igual de cerca del GPS: decide la distancia de la EMT
const DIR_GPS_GAP_M = 150 // diferencia de cercanía con la que el GPS decide el sentido
const DIR_DIST_GAP_M = 400 // diferencia con la distancia de la EMT con la que esta decide el sentido

interface GpsFit {
  idx: number // parada en la que empieza el tramo: la última que el bus ha pasado
  d: number // metros del GPS al tramo
  gap: number // diferencia entre lo que queda por recorrer desde ahí y la distancia de la EMT
}

// Tramo entre paradas anteriores a la del usuario más cercano al GPS del bus. Si varios quedan casi igual
// de cerca (líneas que pasan dos veces por la misma calle), el que cuadra con la distancia de la EMT.
function fitGps(stops: RouteStop[], userIdx: number, pos: LatLon, dist: number): GpsFit | null {
  if (!stops[userIdx]?.pos) return null
  const fits: GpsFit[] = []
  let along = 0 // metros por el recorrido desde la parada `next` hasta la del usuario
  let next = userIdx
  for (let i = userIdx - 1; i >= 0; i--) {
    const a = stops[i].pos
    const b = stops[next].pos
    if (!a || !b) continue
    const seg = haversine(a, b)
    const { d, k } = projectOnSegment(pos, a, b)
    fits.push({ idx: i, d, gap: Number.isFinite(dist) ? Math.abs(along + (1 - k) * seg - dist) : 0 })
    along += seg
    next = i
  }
  const best = fits.reduce<GpsFit | null>((m, f) => (!m || f.d < m.d ? f : m), null)
  if (!best || best.d > MAX_OFF_ROUTE_M) return null
  return fits.filter((f) => f.d <= best.d + NEAR_TIE_M).reduce((m, f) => (f.gap < m.gap ? f : m))
}

// Última parada que el bus ha pasado antes de la del usuario (-1 si no se sabe).
// Con GPS, el tramo del recorrido donde cae; sin él, restando DistanceBus hacia atrás en línea recta.
export function locateBus(stops: RouteStop[], userIdx: number, bus?: BusHint): number {
  const dist = Number(bus?.dist)
  if (bus?.pos && userIdx > 0) {
    const fit = fitGps(stops, userIdx, bus.pos, dist)
    if (fit) return fit.idx
  }
  if (userIdx > 0 && Number.isFinite(dist) && dist > 0) {
    let acc = 0
    for (let k = userIdx; k > 0; k--) {
      acc += haversine(stops[k - 1].pos, stops[k].pos)
      if (acc >= dist) return k - 1
    }
    return 0
  }
  return userIdx === 0 || dist === 0 ? userIdx - 1 : -1
}

const DEST_NOISE = new Set(['del', 'las', 'los', 'avenida', 'avda', 'plaza', 'pza', 'calle', 'paseo', 'glorieta'])
const words = (s: string) => new Set(norm(s).split(/[^a-z0-9]+/).filter((w) => w.length > 2 && !DEST_NOISE.has(w)))

// Palabras que comparten el destino del bus y la parada final del sentido.
const destScore = (stops: RouteStop[], dest: string) => {
  const w = words(dest)
  return [...words(stops[stops.length - 1]?.name ?? '')].filter((x) => w.has(x)).length
}

interface Direction {
  stops: RouteStop[]
  userIdx: number
}

// La parada puede estar en los dos sentidos (cabeceras, tramos compartidos). Por orden: el sentido por el
// que circula el GPS del bus, el que acaba donde dice su destino y, si nada decide, el que tiene más paradas
// tras la del usuario.
function pickDirection(cands: Direction[], bus?: BusHint): Direction | undefined {
  if (cands.length < 2) return cands[0]
  const dist = Number(bus?.dist)
  const pos = bus?.pos
  if (pos) {
    const fits = cands
      .map((c) => ({ c, f: fitGps(c.stops, c.userIdx, pos, dist) }))
      .filter((x): x is { c: Direction; f: GpsFit } => x.f !== null)
      .sort((x, y) => x.f.d - y.f.d)
    if (fits.length === 1) return fits[0].c
    if (fits.length > 1) {
      const [a, b] = fits
      if (b.f.d - a.f.d > DIR_GPS_GAP_M) return a.c
      if (Number.isFinite(dist) && Math.abs(a.f.gap - b.f.gap) > DIR_DIST_GAP_M) return a.f.gap < b.f.gap ? a.c : b.c
    }
  }
  const dest = bus?.dest
  if (dest) {
    const scored = cands.map((c) => ({ c, s: destScore(c.stops, dest) })).sort((x, y) => y.s - x.s)
    if (scored[0].s > scored[1].s) return scored[0].c
  }
  const after = (c: Direction) => c.stops.length - c.userIdx
  return [...cands].sort((a, b) => after(b) - after(a))[0]
}

// Elige el sentido una vez (al abrir la hoja); después basta locateBus con cada posición nueva.
export async function getRoute(line: string, stopId: string, bus?: BusHint): Promise<RouteInfo> {
  let failure: unknown
  const dirs = await Promise.all(([1, 2] as const).map((d) => lineStops(line, d).catch((e: unknown) => { failure = e; return [] })))
  const cands = dirs
    .map((stops) => ({ stops, userIdx: stops.findIndex((x) => x.id === String(stopId)) }))
    .filter((c) => c.userIdx >= 0)
  const dir = pickDirection(cands, bus)
  if (!dir) throw failure || new Error('No se encontró el recorrido de esta línea')
  return { ...dir, busIdx: locateBus(dir.stops, dir.userIdx, bus) }
}
