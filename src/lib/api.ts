// Cliente de la API de la EMT de Madrid a través de nuestro proxy (/api/emt/*).
// Las credenciales viven solo en el servidor (variables de entorno).
import { haversine, validPoint } from './geo'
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
} from './types'

const TIMEOUT_MS = 12000
const STOPS_TIMEOUT_MS = 45000 // el listado completo pesa bastante más
// El proxy cachea listado y recorridos en la CDN: se sube al cambiar lo que devuelve para una misma ruta.
const API_VERSION = 2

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
    if (ctrl.signal.aborted) throw new Error('La EMT tarda demasiado en responder')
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

const coords = (s: { geometry?: EmtGeometry }): LatLon | null => {
  const c = s.geometry?.coordinates
  return c ? { lon: c[0], lat: c[1] } : null
}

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
// Devuelve { [linea]: [{ eta, dist, bus, dest, pos }, ...] } con los 2 próximos buses por línea.
export async function getArrivals(stopId: string): Promise<LineArrivals> {
  const json = await emt<EmtArrivesData>(`/v2/transport/busemtmad/stops/${stopId}/arrives/`, {
    cultureInfo: 'ES',
    Text_StopRequired_YN: 'N',
    Text_EstimationsRequired_YN: 'Y',
    Text_IncidencesRequired_YN: 'N',
  })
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

async function lineStops(line: string, dir: 1 | 2): Promise<RouteStop[]> {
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

export async function getRoute(line: string, stopId: string, bus?: { dist?: number }): Promise<RouteInfo> {
  let failure: unknown
  const dirs = await Promise.all(([1, 2] as const).map((d) => lineStops(line, d).catch((e: unknown) => { failure = e; return [] })))
  const cands = dirs.filter((s) => s.some((x) => x.id === String(stopId)))
  const after = (s: RouteStop[]) => s.length - s.findIndex((x) => x.id === String(stopId))
  // Si la parada está en ambos sentidos, elegimos el que tenga más paradas tras ella
  const stops = cands.sort((a, b) => after(b) - after(a))[0]
  if (!stops) throw failure || new Error('No se encontró el recorrido de esta línea')
  const userIdx = stops.findIndex((x) => x.id === String(stopId))
  // Estimamos dónde está el bus restando DistanceBus (metros) hacia atrás por el recorrido
  let busIdx = -1
  const dist = Number(bus?.dist)
  if (userIdx > 0 && Number.isFinite(dist) && dist > 0) {
    let acc = 0
    busIdx = 0
    for (let k = userIdx; k > 0; k--) {
      acc += haversine(stops[k - 1].pos, stops[k].pos)
      if (acc >= dist) {
        busIdx = k - 1
        break
      }
    }
  } else if (userIdx === 0 || dist === 0) {
    busIdx = userIdx - 1
  }
  return { stops, userIdx, busIdx }
}
