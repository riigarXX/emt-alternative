// Proxy hacia la API MobilityLabs de la EMT. Corre en el servidor (Vercel Function o
// middleware de Vite en desarrollo): las credenciales EMT_CLIENT_ID / EMT_PASSKEY
// nunca llegan al navegador.
const BASE = 'https://openapi.emtmadrid.es'
// Lista cerrada de lo que usa la app. Las regex van ancladas y no admiten `.` ni `%`:
// con un filtro por prefijo, un `%2e%2e` salía del prefijo y llegaba a otras APIs con nuestro token.
const ROUTES = [
  { kind: 'stopList', method: 'GET', re: /^\/v1\/transport\/busemtmad\/stops\/list\/?$/ },
  { kind: 'arrivals', method: 'POST', re: /^\/v2\/transport\/busemtmad\/stops\/\d+\/arrives\/?$/ },
  { kind: 'lineStops', method: 'GET', re: /^\/v1\/transport\/busemtmad\/lines\/[A-Za-z0-9]+\/stops\/[12]\/?$/ },
]
const OK_CODES = ['00', '01']
const BAD_TOKEN_CODE = '80'

let token = null // { value, exp } (se reutiliza mientras la instancia siga caliente)

async function getToken(env, force) {
  if (!force && token && token.exp > Date.now()) return token.value
  if (!env.EMT_CLIENT_ID || !env.EMT_PASSKEY) throw Object.assign(new Error('Faltan EMT_CLIENT_ID / EMT_PASSKEY en el servidor'), { status: 500 })
  const r = await fetch(`${BASE}/v1/mobilitylabs/user/login/`, {
    headers: { 'X-ClientId': env.EMT_CLIENT_ID, passKey: env.EMT_PASSKEY },
  })
  const j = await r.json().catch(() => ({}))
  const d = j?.data?.[0]
  if (!d?.accessToken) throw Object.assign(new Error(j?.description || 'Login EMT rechazado: revisa las credenciales'), { status: 502 })
  token = { value: d.accessToken, exp: Date.now() + Math.max(60, (d.tokenSecExpiration || 3600) - 120) * 1000 }
  return token.value
}

// El listado completo de paradas pesa varios MB; lo reducimos a lo que usa la app.
function slimStops(j) {
  return {
    code: j.code,
    data: (j.data || []).map((s) => ({
      node: s.node ?? s.stopId ?? s.stop,
      name: s.name,
      geometry: { coordinates: s.geometry?.coordinates },
      dataLine: (s.dataLine || s.lines || []).map((l) => ({ label: typeof l === 'string' ? l : l.label || l.line })),
    })),
  }
}

// La EMT responde HTTP 200 también cuando falla; el fallo solo se ve en `code`.
// En llegadas y recorridos damos por buena cualquier respuesta que traiga datos utilizables.
function hasData(kind, j) {
  if (kind === 'arrivals') return Array.isArray(j.data?.[0]?.Arrive)
  const d = j.data
  const stops = d?.stops || d?.[0]?.stops || d
  return Array.isArray(stops) && stops.some((s) => (s?.stop ?? s?.node ?? s?.stopId) != null)
}

export async function emtProxy(method, path, body, env) {
  const route = ROUTES.find((x) => x.re.test(path))
  if (!route) return { status: 400, json: { error: 'Ruta no permitida' } }
  if (method !== route.method) return { status: 405, json: { error: 'Método no permitido' } }
  const isStopList = route.kind === 'stopList'
  // La EMT solo admite POST con `[]` en el listado; el cliente nos sigue pidiendo GET para que la CDN lo cachee.
  const upstreamMethod = isStopList ? 'POST' : method
  const upstreamBody = isStopList ? [] : (body ?? {})
  try {
    const call = async (force) =>
      fetch(`${BASE}${path}`, {
        method: upstreamMethod,
        headers: { accessToken: await getToken(env, force), ...(upstreamMethod === 'POST' ? { 'Content-Type': 'application/json' } : {}) },
        body: upstreamMethod === 'POST' ? JSON.stringify(upstreamBody) : undefined,
      })
    const send = async (force) => {
      const r = await call(force)
      return { r, json: await r.json().catch(() => null) }
    }
    let { r, json } = await send(false)
    if (r.status === 401 || r.status === 403 || json?.code === BAD_TOKEN_CODE) ({ r, json } = await send(true))
    if (!json) throw new Error(`La EMT devolvió una respuesta no JSON (HTTP ${r.status})`)

    const ok = OK_CODES.includes(json.code)
    const usable = isStopList ? ok && json.data?.length > 0 : hasData(route.kind, json)
    // Un error no puede salir como 200: se vería como "sin autobuses" y la CDN lo guardaría un día.
    // No reenviamos `description`: la EMT a veces incluye en ella el accessToken.
    if (!r.ok || (!usable && (isStopList || !ok))) {
      const code = json.code ? ` (código ${String(json.code).slice(0, 8)})` : ''
      return { status: r.ok ? 502 : r.status, json: { error: `La EMT devolvió un error${code}` } }
    }
    return {
      status: 200,
      json: isStopList ? slimStops(json) : json,
      cache: route.kind !== 'arrivals' && ok && usable,
    }
  } catch (e) {
    return { status: e.status || 502, json: { error: e.message } }
  }
}
