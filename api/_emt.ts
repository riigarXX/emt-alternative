// Proxy hacia la API MobilityLabs de la EMT. Corre en el servidor (Vercel Function o
// middleware de Vite en desarrollo): las credenciales EMT_CLIENT_ID / EMT_PASSKEY
// nunca llegan al navegador.
import { slimBikeStations } from './_bicimad.js'

const BASE = 'https://openapi.emtmadrid.es'

type RouteKind = 'stopList' | 'arrivals' | 'lineStops' | 'bikeStations'

// Lista cerrada de lo que usa la app. Las regex van ancladas y no admiten `.` ni `%`:
// con un filtro por prefijo, un `%2e%2e` salía del prefijo y llegaba a otras APIs con nuestro token.
const ROUTES: { kind: RouteKind; method: string; re: RegExp }[] = [
  { kind: 'stopList', method: 'GET', re: /^\/v1\/transport\/busemtmad\/stops\/list\/?$/ },
  { kind: 'arrivals', method: 'POST', re: /^\/v2\/transport\/busemtmad\/stops\/\d+\/arrives\/?$/ },
  { kind: 'lineStops', method: 'GET', re: /^\/v1\/transport\/busemtmad\/lines\/([A-Za-z0-9]+)\/stops\/([12])\/?$/ },
  { kind: 'bikeStations', method: 'GET', re: /^\/v1\/transport\/bicimad\/stations\/?$/ },
]
const OK_CODES = ['00', '01']
const BAD_TOKEN_CODE = '80'

export type Env = Record<string, string | undefined>

// Caché en la CDN de una respuesta correcta: `long` para lo que casi no cambia (listado, recorridos),
// `short` para la disponibilidad de BiciMAD, que cambia cada minuto.
export type CacheKind = 'long' | 'short'

export interface ProxyResult {
  status: number
  json: unknown
  cache?: CacheKind
}

// Respuestas de la EMT: solo los campos que se leen, todos opcionales porque llegan de fuera.
interface EmtResponse<T = unknown> {
  code?: string
  description?: string
  data?: T
}
interface EmtLogin {
  accessToken?: string
  tokenSecExpiration?: number
}
interface EmtLineInfo {
  line: string
  label: string
}
interface EmtRawStop {
  node?: string | number
  stopId?: string | number
  stop?: string | number
  name?: string
  geometry?: { coordinates?: number[] }
  lines?: string[]
}

class HttpError extends Error {
  constructor(message: string, readonly status: number) {
    super(message)
  }
}

let token: { value: string; exp: number } | null = null // se reutiliza mientras la instancia siga caliente

async function getToken(env: Env, force: boolean): Promise<string> {
  if (!force && token && token.exp > Date.now()) return token.value
  if (!env.EMT_CLIENT_ID || !env.EMT_PASSKEY) throw new HttpError('Faltan EMT_CLIENT_ID / EMT_PASSKEY en el servidor', 500)
  const r = await fetch(`${BASE}/v1/mobilitylabs/user/login/`, {
    headers: { 'X-ClientId': env.EMT_CLIENT_ID, passKey: env.EMT_PASSKEY },
  })
  const j = (await r.json().catch(() => ({}))) as EmtResponse<EmtLogin[]> | null
  const d = j?.data?.[0]
  if (!d?.accessToken) throw new HttpError(j?.description || 'Login EMT rechazado: revisa las credenciales', 502)
  token = { value: d.accessToken, exp: Date.now() + Math.max(60, (d.tokenSecExpiration || 3600) - 120) * 1000 }
  return token.value
}

type Requester = (url: string, verb: string, payload?: unknown) => Promise<{ r: Response; json: EmtResponse }>

let lineInfo: { data: EmtLineInfo[]; exp: number } | null = null // cambia muy poco: se guarda un día por instancia

// Todas las líneas con su código interno (`line`) y su etiqueta pública (`label`).
async function getLineInfo(request: Requester): Promise<EmtLineInfo[]> {
  if (lineInfo && lineInfo.exp > Date.now()) return lineInfo.data
  const today = new Date().toISOString().slice(0, 10).replace(/-/g, '')
  const { r, json } = await request(`/v1/transport/busemtmad/lines/info/${today}/`, 'GET')
  const data = json.data as EmtLineInfo[] | undefined
  if (!r.ok || !OK_CODES.includes(json.code ?? '') || !data?.length) throw new Error('La EMT no devolvió la información de las líneas')
  lineInfo = { data, exp: Date.now() + 864e5 }
  return lineInfo.data
}

const byLabel = new Intl.Collator('es', { numeric: true }).compare

// El listado completo de paradas pesa varios MB; lo reducimos a lo que usa la app.
// Sus líneas vienen como `código/sentido` ("068/1") y el código interno no siempre es la etiqueta
// pública (068 es la C1, 501 la N1, 361 la 001): la correspondencia la da `lines/info`.
function slimStops(j: EmtResponse, lines: EmtLineInfo[]) {
  const labels = new Map(lines.map((l) => [l.line, l.label]))
  const publicLines = (raw: string[]) =>
    [...new Set(raw.map((l) => labels.get(l.split('/')[0])).filter((l): l is string => Boolean(l)))].sort(byLabel)
  return {
    code: j.code,
    data: ((j.data as EmtRawStop[] | undefined) || []).map((s) => ({
      node: s.node ?? s.stopId ?? s.stop,
      name: s.name,
      geometry: { coordinates: s.geometry?.coordinates },
      dataLine: publicLines(s.lines || []).map((label) => ({ label })),
    })),
  }
}

// Lectura segura de un campo de un JSON externo de forma desconocida.
const prop = (o: unknown, k: string): unknown => (o && typeof o === 'object' ? (o as Record<string, unknown>)[k] : undefined)

// La EMT responde HTTP 200 también cuando falla; el fallo solo se ve en `code`.
// En llegadas y recorridos damos por buena cualquier respuesta que traiga datos utilizables.
function hasData(kind: RouteKind, j: EmtResponse): boolean {
  const d = j.data
  if (kind === 'arrivals') return Array.isArray(prop(prop(d, '0'), 'Arrive'))
  const stops = prop(d, 'stops') || prop(prop(d, '0'), 'stops') || d
  return Array.isArray(stops) && stops.some((s) => (prop(s, 'stop') ?? prop(s, 'node') ?? prop(s, 'stopId')) != null)
}

export async function emtProxy(method: string | undefined, path: string, body: unknown, env: Env): Promise<ProxyResult> {
  const route = ROUTES.find((x) => x.re.test(path))
  if (!route) return { status: 400, json: { error: 'Ruta no permitida' } }
  if (method !== route.method) return { status: 405, json: { error: 'Método no permitido' } }
  const isStopList = route.kind === 'stopList'
  // La EMT solo admite POST con `[]` en el listado; el cliente nos sigue pidiendo GET para que la CDN lo cachee.
  const upstreamMethod = isStopList ? 'POST' : method
  const upstreamBody = isStopList ? [] : (body ?? {})
  try {
    // llama a la EMT y, si el token ya no vale, lo renueva y reintenta una vez
    const request: Requester = async (url, verb, payload) => {
      const send = async (force: boolean) => {
        const r = await fetch(`${BASE}${url}`, {
          method: verb,
          headers: { accessToken: await getToken(env, force), ...(verb === 'POST' ? { 'Content-Type': 'application/json' } : {}) },
          body: verb === 'POST' ? JSON.stringify(payload) : undefined,
        })
        return { r, json: (await r.json().catch(() => null)) as EmtResponse | null }
      }
      let res = await send(false)
      if (res.r.status === 401 || res.r.status === 403 || res.json?.code === BAD_TOKEN_CODE) res = await send(true)
      const { r, json } = res
      if (!json) throw new Error(`La EMT devolvió una respuesta no JSON (HTTP ${r.status})`)
      return { r, json }
    }
    let upstreamPath = path
    if (route.kind === 'lineStops') {
      // La app pide el recorrido por la etiqueta pública y la EMT lo espera por código. La etiqueta
      // manda: "001" es la línea 361, no el código 001 (que es la línea 1).
      const [, label, direction] = path.match(route.re) ?? []
      const code = (await getLineInfo(request)).find((l) => l.label === label)?.line ?? label
      upstreamPath = `/v1/transport/busemtmad/lines/${encodeURIComponent(code)}/stops/${direction}/`
    }
    const { r, json } = await request(upstreamPath, upstreamMethod, upstreamBody)

    const ok = OK_CODES.includes(json.code ?? '')
    if (route.kind === 'bikeStations') {
      // Solo con estaciones utilizables: una lista vacía cacheada dejaría el mapa sin bicis un rato.
      const stations = r.ok && ok ? slimBikeStations(json.data) : []
      if (!stations.length) {
        const code = json.code ? ` (código ${String(json.code).slice(0, 8)})` : ''
        return { status: r.ok ? 502 : r.status, json: { error: `BiciMAD no devolvió estaciones${code}` } }
      }
      return { status: 200, json: { code: json.code, data: stations }, cache: 'short' }
    }
    const usable = isStopList ? ok && Array.isArray(json.data) && json.data.length > 0 : hasData(route.kind, json)
    // Un error no puede salir como 200: se vería como "sin autobuses" y la CDN lo guardaría un día.
    // No reenviamos `description`: la EMT a veces incluye en ella el accessToken.
    if (!r.ok || (!usable && (isStopList || !ok))) {
      const code = json.code ? ` (código ${String(json.code).slice(0, 8)})` : ''
      return { status: r.ok ? 502 : r.status, json: { error: `La EMT devolvió un error${code}` } }
    }
    return {
      status: 200,
      // sin la correspondencia de líneas es mejor fallar que dejar cacheado un listado erróneo
      // (las llegadas se reenvían tal cual, incluida la `geometry` con el GPS de cada bus)
      json: isStopList ? slimStops(json, await getLineInfo(request)) : json,
      cache: route.kind !== 'arrivals' && ok && usable ? 'long' : undefined,
    }
  } catch (e) {
    return { status: e instanceof HttpError ? e.status : 502, json: { error: e instanceof Error ? e.message : String(e) } }
  }
}
