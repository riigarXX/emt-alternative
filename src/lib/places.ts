// Origen y destino del planificador: la ubicación del usuario, una dirección (CartoCiudad a través de
// /api/geo) o una parada del listado. Los destinos recientes se guardan solo en este dispositivo.
import type { LatLon, Stop } from './types'

export interface Place {
  id: string
  label: string
  sublabel: string
  type: string
  lat: number | null // null: CartoCiudad no lo trae en el autocompletado y hay que resolverlo
  lon: number | null
}

export type TripEnd =
  | { kind: 'me' }
  | ({ kind: 'place'; id: string; label: string; sublabel: string } & LatLon)
  | ({ kind: 'stop'; id: string; label: string; sublabel: string; lines: string[] } & LatLon)

export type FixedEnd = Exclude<TripEnd, { kind: 'me' }>

export const MAX_TRIP_RECENTS = 6
const GEO_TIMEOUT_MS = 10000

const str = (v: unknown) => (typeof v === 'string' ? v : '')
const num = (v: unknown, max: number) => (typeof v === 'number' && Number.isFinite(v) && v !== 0 && Math.abs(v) <= max ? v : null)

// Lo que llega del proxy se vuelve a validar: sin id o sin texto no se puede mostrar.
export function parsePlace(raw: unknown): Place | null {
  if (!raw || typeof raw !== 'object') return null
  const o = raw as Record<string, unknown>
  const id = str(o.id)
  const label = str(o.label)
  if (!id || !label) return null
  const lat = num(o.lat, 90)
  const lon = num(o.lon, 180)
  return { id, label, sublabel: str(o.sublabel), type: str(o.type), lat: lat !== null && lon !== null ? lat : null, lon: lat !== null && lon !== null ? lon : null }
}

async function geo(params: URLSearchParams, signal?: AbortSignal): Promise<unknown> {
  // tiempo máximo propio, encadenado a la cancelación de quien llama
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), GEO_TIMEOUT_MS)
  const onAbort = () => ctrl.abort()
  signal?.addEventListener('abort', onAbort)
  try {
    const res = await fetch(`/api/geo?${params}`, { signal: ctrl.signal })
    const json = (await res.json().catch(() => null)) as { data?: unknown; error?: string } | null
    if (!res.ok) throw new Error(json?.error || `Error ${res.status} al buscar la dirección`)
    return json?.data
  } catch (e) {
    if (signal?.aborted) throw e
    if (ctrl.signal.aborted) throw new Error('El buscador de direcciones tarda demasiado')
    throw e
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', onAbort)
  }
}

export async function searchPlaces(q: string, signal?: AbortSignal): Promise<Place[]> {
  const data = await geo(new URLSearchParams({ q }), signal)
  return Array.isArray(data) ? data.map(parsePlace).filter((p): p is Place => p !== null) : []
}

// Coordenadas de un candidato; si ya las trae, sin pedir nada.
export async function resolvePlace(p: Place, signal?: AbortSignal): Promise<Place & LatLon> {
  if (p.lat !== null && p.lon !== null) return { ...p, lat: p.lat, lon: p.lon }
  const full = parsePlace(await geo(new URLSearchParams({ id: p.id, type: p.type }), signal))
  if (!full || full.lat === null || full.lon === null) throw new Error('No se encontró esa dirección')
  return { ...p, lat: full.lat, lon: full.lon }
}

export const placeEnd = (p: Place & LatLon): FixedEnd => ({ kind: 'place', id: p.id, label: p.label, sublabel: p.sublabel, lat: p.lat, lon: p.lon })

// Una parada como extremo; sin coordenadas (favoritos guardados) no sirve.
export function stopEnd(s: Stop): FixedEnd | null {
  if (!Number.isFinite(s.lat) || !Number.isFinite(s.lon)) return null
  return { kind: 'stop', id: s.id, label: s.name || `Parada ${s.id}`, sublabel: `Parada ${s.id}`, lines: s.lines, lat: s.lat!, lon: s.lon! }
}

export const endKey = (e: TripEnd) => (e.kind === 'me' ? 'me' : `${e.kind}:${e.id}`)

// Lo guardado puede venir de otra versión: solo extremos bien formados y sin repetir.
export function parseTripRecents(raw: unknown): FixedEnd[] {
  if (!Array.isArray(raw)) return []
  const seen = new Set<string>()
  const out: FixedEnd[] = []
  for (const x of raw) {
    if (!x || typeof x !== 'object') continue
    const o = x as Record<string, unknown>
    const lat = num(o.lat, 90)
    const lon = num(o.lon, 180)
    const id = str(o.id)
    const label = str(o.label)
    if ((o.kind !== 'place' && o.kind !== 'stop') || !id || !label || lat === null || lon === null) continue
    const end: FixedEnd =
      o.kind === 'stop'
        ? { kind: 'stop', id, label, sublabel: str(o.sublabel), lat, lon, lines: Array.isArray(o.lines) ? o.lines.filter((l): l is string => typeof l === 'string') : [] }
        : { kind: 'place', id, label, sublabel: str(o.sublabel), lat, lon }
    const key = endKey(end)
    if (seen.has(key)) continue
    seen.add(key)
    out.push(end)
  }
  return out.slice(0, MAX_TRIP_RECENTS)
}

export function addTripRecent(list: FixedEnd[], end: FixedEnd, max = MAX_TRIP_RECENTS): FixedEnd[] {
  return [end, ...list.filter((e) => endKey(e) !== endKey(end))].slice(0, max)
}
