// Proxy hacia el geocodificador de CartoCiudad (IGN). Corre en el servidor (Vercel Function o middleware
// de Vite en desarrollo): el navegador nunca habla con CartoCiudad, así que no le llega la IP del usuario
// ni sus cabeceras, solo la consulta. La respuesta se recorta a lo que usa la app.
//
// Forma comprobada (dic. 2026): `candidates` devuelve un array plano de
// { id, type, address, province, provinceCode, muni, muniCode, postalCode, poblacion, lat, lng, … }.
// Los portales y topónimos traen lat/lng; calles y poblaciones llegan con lat 0 y lng 0 y se resuelven
// después con `find?id=&type=`, que devuelve un único objeto con la misma forma (y la geometría, que no usamos).

const BASE = 'https://www.cartociudad.es/geocoder/api/geocoder'
const USER_AGENT = 'BusMadrid-PWA/1.0 (proxy de geocodificación)'
const TIMEOUT_MS = 8000

// Solo la provincia de Madrid (que coincide con la Comunidad); el municipio de Madrid, donde circula la
// EMT, va primero.
const PROVINCE = 'Madrid'
const PROVINCE_CODE = '28'
const CITY_CODE = '28079'

export const MIN_QUERY = 3
export const MAX_QUERY = 80
export const MAX_RESULTS = 8
const UPSTREAM_LIMIT = 12

// Tipos de CartoCiudad que se pueden resolver con `find`.
const FIND_TYPES = new Set(['portal', 'callejero', 'toponimo', 'poblacion', 'municipio', 'carretera', 'codpost', 'ngbe', 'expendeduria', 'punto_recarga_electrica'])
const ID_RE = /^[\p{L}\p{N}._-]{1,64}$/u

export interface GeoPlace {
  id: string
  label: string
  sublabel: string
  type: string
  lat: number | null // null: hay que resolverlo con `find`
  lon: number | null
}

export interface GeoResult {
  status: number
  json: unknown
  cache: boolean
}

type Raw = Record<string, unknown>
const isObj = (o: unknown): o is Raw => Boolean(o) && typeof o === 'object' && !Array.isArray(o)
const text = (v: unknown): string => (typeof v === 'string' || typeof v === 'number' ? String(v).trim() : '')

// Se quitan los caracteres que no aparecen en una dirección y se compactan los espacios.
export function cleanQuery(q: unknown): string | null {
  if (typeof q !== 'string') return null
  const s = q.replace(/[^\p{L}\p{N}\s,.'ºª/()-]/gu, ' ').replace(/\s+/g, ' ').trim()
  if (s.length < MIN_QUERY) return null
  return s.slice(0, MAX_QUERY)
}

const LOWER = new Set(['de', 'del', 'la', 'las', 'los', 'el', 'y', 'e', 'en', 'a'])

// CartoCiudad da las vías en mayúsculas ("CALLE GRAN VIA 1"): se pasan a tipo título para leerlas mejor.
export function titleCase(s: string): string {
  if (s !== s.toUpperCase()) return s
  return s
    .toLowerCase()
    .split(' ')
    .map((w, i) => (i > 0 && LOWER.has(w.replace(/[()]/g, '')) ? w : w.replace(/^(\(?)(\p{L})/u, (_, p: string, c: string) => p + c.toUpperCase())))
    .join(' ')
}

function coord(v: unknown, max: number): number | null {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v) : NaN
  return Number.isFinite(n) && n !== 0 && Math.abs(n) <= max ? n : null
}

// Un candidato de CartoCiudad recortado; null si no es de la provincia de Madrid o no sirve.
export function slimPlace(raw: unknown): GeoPlace | null {
  if (!isObj(raw)) return null
  const id = text(raw.id)
  const type = text(raw.type).toLowerCase()
  if (!id || !type || text(raw.provinceCode) !== PROVINCE_CODE) return null
  const address = text(raw.address)
  const muni = text(raw.muni)
  // "CALLE GRAN VIA 1, Madrid": el municipio va detrás de la última coma y ya sale en el sublabel
  const cut = address.lastIndexOf(', ')
  const main = cut > 0 ? address.slice(0, cut) : address
  const label = titleCase(main || muni)
  if (!label) return null
  const postal = text(raw.postalCode).split(/\s+/)[0]
  const sublabel = [postal, muni].filter(Boolean).join(' ')
  let lat = coord(raw.lat, 90)
  let lon = coord(raw.lng ?? raw.lon, 180)
  if (lat === null || lon === null) lat = lon = null
  return { id, label, sublabel, type, lat, lon }
}

// Candidatos del municipio de Madrid primero (manteniendo el orden de CartoCiudad), sin repetir id.
export function slimCandidates(data: unknown): GeoPlace[] {
  if (!Array.isArray(data)) return []
  const seen = new Set<string>()
  const city: GeoPlace[] = []
  const rest: GeoPlace[] = []
  for (const raw of data) {
    const p = slimPlace(raw)
    if (!p || seen.has(p.id)) continue
    seen.add(p.id)
    ;(isObj(raw) && text(raw.muniCode) === CITY_CODE ? city : rest).push(p)
  }
  return [...city, ...rest].slice(0, MAX_RESULTS)
}

type Query = Record<string, string | string[] | undefined>
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)

async function upstream(url: string, fetchImpl: typeof fetch): Promise<unknown> {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS)
  try {
    // sin cabeceras del usuario: solo las nuestras
    const r = await fetchImpl(url, { headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' }, signal: ctrl.signal })
    if (!r.ok) throw new Error(`CartoCiudad respondió HTTP ${r.status}`)
    return await r.json()
  } finally {
    clearTimeout(timer)
  }
}

// `?q=` autocompleta; `?id=&type=` resuelve las coordenadas de un candidato que no las traía.
export async function geoProxy(method: string | undefined, query: Query, fetchImpl: typeof fetch = fetch): Promise<GeoResult> {
  if (method !== 'GET') return { status: 405, json: { error: 'Método no permitido' }, cache: false }
  const rawQ = one(query.q)
  const id = one(query.id)
  try {
    if (rawQ !== undefined) {
      const q = cleanQuery(rawQ)
      if (!q) return { status: 400, json: { error: `Escribe al menos ${MIN_QUERY} caracteres` }, cache: false }
      const params = new URLSearchParams({ q, limit: String(UPSTREAM_LIMIT), provincia_filter: PROVINCE })
      const data = slimCandidates(await upstream(`${BASE}/candidates?${params}`, fetchImpl))
      return { status: 200, json: { data }, cache: true }
    }
    if (id !== undefined) {
      const type = (one(query.type) ?? '').toLowerCase()
      if (!ID_RE.test(id) || !FIND_TYPES.has(type)) return { status: 400, json: { error: 'Lugar no válido' }, cache: false }
      const place = slimPlace(await upstream(`${BASE}/find?${new URLSearchParams({ id, type })}`, fetchImpl))
      if (!place || place.lat === null) return { status: 404, json: { error: 'No se encontró ese lugar en Madrid' }, cache: false }
      return { status: 200, json: { data: place }, cache: true }
    }
    return { status: 400, json: { error: 'Falta la consulta' }, cache: false }
  } catch {
    // sin detalles: el mensaje de CartoCiudad no aporta nada al usuario
    return { status: 502, json: { error: 'El buscador de direcciones no responde' }, cache: false }
  }
}
