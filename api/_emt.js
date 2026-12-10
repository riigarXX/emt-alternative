// Proxy hacia la API MobilityLabs de la EMT. Corre en el servidor (Vercel Function o
// middleware de Vite en desarrollo): las credenciales EMT_CLIENT_ID / EMT_PASSKEY
// nunca llegan al navegador.
const BASE = 'https://openapi.emtmadrid.es'
const ALLOWED = /^\/v[123]\/transport\/busemtmad\//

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

export async function emtProxy(method, path, body, env) {
  if (!ALLOWED.test(path) || path.includes('..')) return { status: 400, json: { error: 'Ruta no permitida' } }
  if (method !== 'GET' && method !== 'POST') return { status: 405, json: { error: 'Método no permitido' } }
  const isStopList = /\/stops\/list\/?$/.test(path)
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
    let r = await call(false)
    if (r.status === 401 || r.status === 403) r = await call(true)
    let json = await r.json().catch(() => {
      throw new Error(`La EMT devolvió una respuesta no JSON (HTTP ${r.status})`)
    })
    if (isStopList) {
      // Un error aquí no puede salir como 200: la CDN guardaría un día una lista vacía.
      if (json.code !== '00') return { status: 502, json: { error: json.description || 'La EMT no devolvió el listado de paradas' } }
      json = slimStops(json)
    }
    return { status: r.ok ? 200 : r.status, json, cache: isStopList || /\/lines\/[^/]+\/stops\//.test(path) }
  } catch (e) {
    return { status: e.status || 502, json: { error: e.message } }
  }
}
