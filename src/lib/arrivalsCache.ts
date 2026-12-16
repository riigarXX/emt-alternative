import type { LineArrivals } from './types'

// Últimos tiempos buenos por parada, para enseñar algo al abrir sin conexión.
export interface CachedArrivals {
  lines: LineArrivals
  t: number
}

export type ArrivalsCache = Record<string, CachedArrivals>

const KEY = 'bus.arrivalsCache'
export const MAX_CACHED_STOPS = 30
// Más viejos que esto ya no orientan: mejor la carga normal que unos tiempos engañosos.
export const MAX_CACHE_AGE_MS = 30 * 60 * 1000

const isEntry = (v: unknown): v is CachedArrivals => {
  if (!v || typeof v !== 'object') return false
  const { lines, t } = v as Record<string, unknown>
  return typeof t === 'number' && Number.isFinite(t) && Boolean(lines) && typeof lines === 'object' && !Array.isArray(lines)
}

// Descarta lo mal formado y lo caducado (o con hora futura, por un reloj cambiado).
export function parseArrivalsCache(raw: unknown, now: number): ArrivalsCache {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
  const out: ArrivalsCache = {}
  for (const [id, v] of Object.entries(raw as Record<string, unknown>)) {
    if (isEntry(v) && v.t <= now && now - v.t <= MAX_CACHE_AGE_MS) out[id] = { lines: v.lines, t: v.t }
  }
  return out
}

// Añade o sustituye una parada y se queda con las más recientes.
export function putArrivals(cache: ArrivalsCache, id: string, entry: CachedArrivals, max = MAX_CACHED_STOPS): ArrivalsCache {
  const entries = Object.entries({ ...cache, [id]: entry })
  if (entries.length <= max) return Object.fromEntries(entries)
  return Object.fromEntries(entries.sort(([, a], [, b]) => b.t - a.t).slice(0, max))
}

function read(): unknown {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? 'null')
  } catch {
    return null
  }
}

export const loadArrivalsCache = (now = Date.now()): ArrivalsCache => parseArrivalsCache(read(), now)

// Se lee antes de escribir porque varias vistas (favoritos, parada, recorrido) comparten la caché.
export function saveArrivals(id: string, entry: CachedArrivals) {
  try {
    localStorage.setItem(KEY, JSON.stringify(putArrivals(loadArrivalsCache(entry.t), id, entry)))
  } catch {
    // sin espacio o en modo privado: la caché es solo una ayuda
  }
}
