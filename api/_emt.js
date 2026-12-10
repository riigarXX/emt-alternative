// Proxy hacia la API MobilityLabs de la EMT. Corre en el servidor (Vercel Function o
// middleware de Vite en desarrollo): las credenciales EMT_CLIENT_ID / EMT_PASSKEY
// nunca llegan al navegador.
const BASE = 'https://openapi.emtmadrid.es'
// Lista cerrada de lo que usa la app. Las regex van ancladas y no admiten `.` ni `%`:
// con un filtro por prefijo, un `%2e%2e` salía del prefijo y llegaba a otras APIs con nuestro token.
const ROUTES = [
  { kind: 'stopList', method: 'GET', re: /^\/v1\/transport\/busemtmad\/stops\/list\/?$/ },
  { kind: 'arrivals', method: 'POST', re: /^\/v2\/transport\/busemtmad\/stops\/\d+\/arrives\/?$/ },
  { kind: 'lineStops', method: 'GET', re: /^\/v1\/transport\/busemtmad\/lines\/([A-Za-z0-9]+)\/stops\/([12])\/?$/ },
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

let lineInfo = null // { data, exp } (cambia muy poco: se guarda un día por instancia)

// Todas las líneas con su código interno (`line`) y su etiqueta pública (`label`).
async function getLineInfo(request) {
  if (lineInfo && lineInfo.exp > Date.now()) return lineInfo.data
  const today = new Date().toISOString().slice(0, 10).replace(/-/g, '')
  const { r, json } = await request(`/v1/transport/busemtmad/lines/info/${today}/`, 'GET')
  if (!r.ok || !OK_CODES.includes(json.code) || !json.data?.length) throw new Error('La EMT no devolvió la información de las líneas')
  lineInfo = { data: json.data, exp: Date.now() + 864e5 }
  return lineInfo.data
}

const byLabel = new Intl.Collator('es', { numeric: true }).compare

// El listado completo de paradas pesa varios MB; lo reducimos a lo que usa la app.
// Sus líneas vienen como `código/sentido` ("068/1") y el código interno no siempre es la etiqueta
// pública (068 es la C1, 501 la N1, 361 la 001): la correspondencia la da `lines/info`.
function slimStops(j, lines) {
  const labels = new Map(lines.map((l) => [l.line, l.label]))
  const publicLines = (raw) =>
    [...new Set(raw.map((l) => labels.get(l.split('/')[0])).filter(Boolean))].sort(byLabel)
  return {
    code: j.code,
    data: (j.data || []).map((s) => ({
      node: s.node ?? s.stopId ?? s.stop,
      name: s.name,
      geometry: { coordinates: s.geometry?.coordinates },
      dataLine: publicLines(s.lines || []).map((label) => ({ label })),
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
    // llama a la EMT y, si el token ya no vale, lo renueva y reintenta una vez
    const request = async (url, verb, payload) => {
      const send = async (force) => {
        const r = await fetch(`${BASE}${url}`, {
          method: verb,
          headers: { accessToken: await getToken(env, force), ...(verb === 'POST' ? { 'Content-Type': 'application/json' } : {}) },
          body: verb === 'POST' ? JSON.stringify(payload) : undefined,
        })
        return { r, json: await r.json().catch(() => null) }
      }
      let res = await send(false)
      if (res.r.status === 401 || res.r.status === 403 || res.json?.code === BAD_TOKEN_CODE) res = await send(true)
      if (!res.json) throw new Error(`La EMT devolvió una respuesta no JSON (HTTP ${res.r.status})`)
      return res
    }
    let upstreamPath = path
    if (route.kind === 'lineStops') {
      // La app pide el recorrido por la etiqueta pública y la EMT lo espera por código. La etiqueta
      // manda: "001" es la línea 361, no el código 001 (que es la línea 1).
      const [, label, direction] = path.match(route.re)
      const code = (await getLineInfo(request)).find((l) => l.label === label)?.line ?? label
      upstreamPath = `/v1/transport/busemtmad/lines/${encodeURIComponent(code)}/stops/${direction}/`
    }
    const { r, json } = await request(upstreamPath, upstreamMethod, upstreamBody)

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
      // sin la correspondencia de líneas es mejor fallar que dejar cacheado un listado erróneo
      json: isStopList ? slimStops(json, await getLineInfo(request)) : json,
      cache: route.kind !== 'arrivals' && ok && usable,
    }
  } catch (e) {
    return { status: e.status || 502, json: { error: e.message } }
  }
}
