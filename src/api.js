// Cliente de la API de la EMT de Madrid a través de nuestro proxy (/api/emt/*).
// Las credenciales viven solo en el servidor (variables de entorno).

const TIMEOUT_MS = 12000
const STOPS_TIMEOUT_MS = 45000 // el listado completo pesa bastante más
// El proxy cachea listado y recorridos en la CDN: se sube al cambiar lo que devuelve para una misma ruta.
const API_VERSION = 2

async function emt(path, body, timeout = TIMEOUT_MS) {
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
    const json = await res.json().catch(() => null)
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
export const norm = (s) =>
  String(s ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()

const rad = (d) => (d * Math.PI) / 180
export function haversine(a, b) {
  if (!a || !b) return 400
  const R = 6371000
  const dLat = rad(b.lat - a.lat)
  const dLon = rad(b.lon - a.lon)
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2
  return 2 * R * Math.asin(Math.sqrt(h))
}

const coords = (s) => {
  const c = s.geometry?.coordinates
  return c ? { lon: c[0], lat: c[1] } : null
}

/* ---------- paradas (buscador) ---------- */
const STOPS_CACHE = 'bus.stops.v3'
let stopsMem = null
let stopsPending = null

// Buscar y Mapa comparten la descarga: cambiar de pestaña a medias no la repite.
export function getStops() {
  if (stopsMem) return Promise.resolve(stopsMem)
  stopsPending ||= loadStops().finally(() => { stopsPending = null })
  return stopsPending
}

async function loadStops() {
  try {
    localStorage.removeItem('bus.stops.v2') // tenía códigos internos y ocupa sitio que necesita la nueva
    const cached = JSON.parse(localStorage.getItem(STOPS_CACHE))
    if (cached?.list?.length && Date.now() - cached.t < 7 * 864e5) return (stopsMem = cached.list)
  } catch {}
  const json = await emt(`/v1/transport/busemtmad/stops/list/?v=${API_VERSION}`, undefined, STOPS_TIMEOUT_MS)
  const list = (json.data || []).map((s) => {
    const p = coords(s)
    return {
      id: String(s.node ?? s.stopId ?? s.stop),
      name: s.name,
      lat: p?.lat,
      lon: p?.lon,
      lines: (s.dataLine || s.lines || []).map((l) => (typeof l === 'string' ? l : l.label || l.line)).filter(Boolean),
    }
  })
  stopsMem = list
  try {
    localStorage.setItem(STOPS_CACHE, JSON.stringify({ t: Date.now(), list }))
  } catch {} // si no cabe en localStorage, se descargará de nuevo en la próxima sesión
  return list
}

export function searchStops(list, q, limit = 40) {
  const t = norm(q).trim()
  if (!t) return []
  if (/^\d+$/.test(t)) {
    const exact = list.filter((s) => s.id === t)
    const pref = list.filter((s) => s.id !== t && s.id.startsWith(t))
    return [...exact, ...pref].slice(0, limit)
  }
  const words = t.split(/\s+/)
  return list
    .filter((s) => {
      const n = s._n || (s._n = norm(s.name))
      return words.every((w) => n.includes(w))
    })
    .slice(0, limit)
}

/* ---------- tiempos de llegada ---------- */
// Devuelve { [linea]: [{ eta, dist, bus, dest }, ...] } con los 2 próximos buses por línea.
export async function getArrivals(stopId) {
  const json = await emt(`/v2/transport/busemtmad/stops/${stopId}/arrives/`, {
      cultureInfo: 'ES',
      Text_StopRequired_YN: 'N',
      Text_EstimationsRequired_YN: 'Y',
      Text_IncidencesRequired_YN: 'N',
    })
  const raw = json?.data?.[0]?.Arrive || []
  const byLine = {}
  for (const a of raw) {
    ;(byLine[a.line] ||= []).push({
      eta: Number(a.estimateArrive),
      dist: Number(a.DistanceBus),
      bus: a.bus,
      dest: a.destination,
    })
  }
  for (const k of Object.keys(byLine)) {
    byLine[k].sort((x, y) => x.eta - y.eta)
    byLine[k] = byLine[k].slice(0, 2)
  }
  return byLine
}

/* ---------- recorrido de la línea ---------- */
const routeCache = new Map()

async function lineStops(line, dir) {
  const key = `${line}/${dir}`
  if (routeCache.has(key)) return routeCache.get(key)
  const json = await emt(`/v1/transport/busemtmad/lines/${line}/stops/${dir}/?v=${API_VERSION}`)
  const d = json.data
  const arr = d?.stops || d?.[0]?.stops || (Array.isArray(d) ? d : [])
  const stops = arr.map((s) => ({
    id: String(s.stop ?? s.node ?? s.stopId),
    name: s.name,
    pos: coords(s),
  }))
  if (stops.length) routeCache.set(key, stops)
  return stops
}

// Devuelve { stops, userIdx, busIdx } — busIdx es la última parada que el bus ya ha pasado.
export async function getRoute(line, stopId, bus) {
  let failure
  const dirs = await Promise.all([1, 2].map((d) => lineStops(line, d).catch((e) => { failure = e; return [] })))
  const cands = dirs.filter((s) => s.some((x) => x.id === String(stopId)))
  const after = (s) => s.length - s.findIndex((x) => x.id === String(stopId))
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


