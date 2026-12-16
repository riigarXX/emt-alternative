// Recorte de las estaciones de BiciMAD (MobilityLabs) a lo que usa la app. Lógica pura, sin red.
// La forma de la respuesta no está garantizada: se aceptan las variantes de nombres de campo conocidas
// (`dock_bikes`, `free_bases`, `total_bases`, `activate`, `no_available`, `light`, `geometry.coordinates`…).

export interface SlimBikeStation {
  id: string
  name: string
  address: string
  lat: number
  lon: number
  bikes: number
  docks: number
  total: number
  active: boolean
}

type Raw = Record<string, unknown>

const isObj = (o: unknown): o is Raw => Boolean(o) && typeof o === 'object' && !Array.isArray(o)

// Primer campo presente (ni null ni cadena vacía) de la lista.
const pick = (o: Raw, keys: string[]): unknown => {
  for (const k of keys) {
    const v = o[k]
    if (v != null && v !== '') return v
  }
  return undefined
}

const count = (v: unknown): number | null => {
  if (v == null || v === '' || typeof v === 'boolean') return null
  const n = Number(v)
  return Number.isFinite(n) && n >= 0 ? Math.round(n) : null
}

const text = (v: unknown): string => (typeof v === 'string' || typeof v === 'number' ? String(v).trim() : '')

// Banderas que llegan como 1/0, "1"/"0", true/false o "true"/"false".
const flag = (v: unknown): boolean | null => {
  if (v == null || v === '') return null
  if (typeof v === 'boolean') return v
  const s = String(v).trim().toLowerCase()
  if (s === '1' || s === 'true' || s === 'yes' || s === 's') return true
  if (s === '0' || s === 'false' || s === 'no' || s === 'n') return false
  return null
}

// [lon, lat] de GeoJSON o campos sueltos; se descartan [0, 0] y valores fuera de rango.
function position(o: Raw): { lat: number; lon: number } | null {
  const c = isObj(o.geometry) ? o.geometry.coordinates : o.coordinates
  let lat: number
  let lon: number
  if (Array.isArray(c) && c.length >= 2) {
    lon = Number(c[0])
    lat = Number(c[1])
  } else {
    lat = Number(pick(o, ['latitude', 'lat', 'latitud']))
    lon = Number(pick(o, ['longitude', 'lon', 'lng', 'longitud']))
  }
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null
  if ((lat === 0 && lon === 0) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null
  return { lat, lon }
}

// `light` 3 es "estación inactiva" en la documentación de BiciMAD (0-2 son niveles de ocupación).
const INACTIVE_LIGHT = 3

export function slimBikeStation(raw: unknown): SlimBikeStation | null {
  if (!isObj(raw)) return null
  const id = text(pick(raw, ['id', 'idStation', 'station_id', 'number']))
  const pos = position(raw)
  if (!id || !pos) return null
  const bikes = count(pick(raw, ['dock_bikes', 'bikes', 'available_bikes', 'num_bikes_available', 'bikesAvailable'])) ?? 0
  const docks = count(pick(raw, ['free_bases', 'free_docks', 'num_docks_available', 'docksAvailable'])) ?? 0
  const total = Math.max(count(pick(raw, ['total_bases', 'total_docks', 'capacity', 'totalBases'])) ?? 0, bikes + docks)
  const activate = flag(pick(raw, ['activate', 'active', 'enabled']))
  const unavailable = flag(raw.no_available)
  const light = count(raw.light)
  return {
    id,
    name: text(pick(raw, ['name', 'nombre'])) || `Estación ${id}`,
    address: text(pick(raw, ['address', 'direccion'])),
    lat: pos.lat,
    lon: pos.lon,
    bikes,
    docks,
    total,
    active: activate !== false && unavailable !== true && light !== INACTIVE_LIGHT,
  }
}

// Lista de estaciones dentro de `data`: un array directo o envuelta en `stations` (también en data[0]).
function rawList(data: unknown): unknown[] {
  const inner = (o: unknown) => (isObj(o) && Array.isArray(o.stations) ? o.stations : null)
  if (Array.isArray(data)) return inner(data[0]) ?? data
  return inner(data) ?? []
}

// Estaciones utilizables (con id y coordenadas), sin repetir id.
export function slimBikeStations(data: unknown): SlimBikeStation[] {
  const seen = new Set<string>()
  const out: SlimBikeStation[] = []
  for (const r of rawList(data)) {
    const s = slimBikeStation(r)
    if (s && !seen.has(s.id)) {
      seen.add(s.id)
      out.push(s)
    }
  }
  return out
}
