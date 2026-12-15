// Edge Function de Supabase (Deno): envía los avisos de llegada por Web Push.
// La llama el cron `push-alerts` (ver supabase/migrations/0003_push_alerts.sql) cada 30 s.
// Fichero autocontenido para poder pegarlo en el editor del Dashboard. Desplegar con
// "Verify JWT" desactivado: la autenticación es la cabecera x-cron-secret.
//
// Secretos de la función: CRON_SECRET, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT (mailto:)
// y, opcional, EMT_PROXY_URL. SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY los pone Supabase.
import { createClient } from 'npm:@supabase/supabase-js@2'
import webpush from 'npm:web-push@3'

// Mismo centinela que src/lib/logic.ts: la EMT lo usa cuando no hay estimación.
const NO_ETA = 999999
const FETCH_TIMEOUT_MS = 10000
const MAX_ROWS = 2000
const CONCURRENCY = 8
const PUSH_TTL_S = 120

interface AlertRow {
  endpoint: string
  subscription: { endpoint: string; keys: { p256dh: string; auth: string } }
  stop_id: string
  stop_name: string
  line: string
  minutes: number
  created_at: string
}

const env = (k: string) => Deno.env.get(k)?.trim() || undefined

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

// Comparación en tiempo constante para no filtrar el secreto por tiempos de respuesta.
function sameSecret(a: string, b: string): boolean {
  const x = new TextEncoder().encode(a)
  const y = new TextEncoder().encode(b)
  if (x.length !== y.length) return false
  let diff = 0
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i]
  return diff === 0
}

const prop = (o: unknown, k: string): unknown => (o && typeof o === 'object' ? (o as Record<string, unknown>)[k] : undefined)

// Misma petición y misma clave de línea que getArrivals (src/lib/api.ts): String(a.line).
// Devuelve el menor eta (segundos) por línea.
async function nextByLine(stopId: string): Promise<Map<string, number>> {
  const base = (env('EMT_PROXY_URL') ?? 'https://emt-alternative.vercel.app').replace(/\/+$/, '')
  const res = await fetch(`${base}/api/emt/v2/transport/busemtmad/stops/${stopId}/arrives/`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      cultureInfo: 'ES',
      Text_StopRequired_YN: 'N',
      Text_EstimationsRequired_YN: 'Y',
      Text_IncidencesRequired_YN: 'N',
    }),
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  })
  if (!res.ok) throw new Error(`Proxy EMT HTTP ${res.status}`)
  const body: unknown = await res.json()
  const raw = prop(prop(prop(body, 'data'), '0'), 'Arrive')
  const out = new Map<string, number>()
  if (!Array.isArray(raw)) return out
  for (const a of raw) {
    const eta = Number(prop(a, 'estimateArrive'))
    if (!Number.isFinite(eta)) continue
    const line = String(prop(a, 'line'))
    const prev = out.get(line)
    if (prev === undefined || eta < prev) out.set(line, eta)
  }
  return out
}

// Ejecuta las tareas con un máximo de `limit` a la vez; ninguna rompe a las demás.
async function pool<T>(items: T[], limit: number, task: (item: T) => Promise<void>): Promise<void> {
  let i = 0
  const worker = async () => {
    while (i < items.length) {
      const item = items[i++]
      try {
        await task(item)
      } catch {
        // cada fallo se contabiliza dentro de la tarea
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker))
}

Deno.serve(async (req) => {
  const secret = env('CRON_SECRET')
  const given = req.headers.get('x-cron-secret') ?? ''
  if (!secret || !sameSecret(given, secret)) return json(401, { error: 'unauthorized' })

  const supabaseUrl = env('SUPABASE_URL')
  const serviceKey = env('SUPABASE_SERVICE_ROLE_KEY')
  const vapidPublic = env('VAPID_PUBLIC_KEY')
  const vapidPrivate = env('VAPID_PRIVATE_KEY')
  if (!supabaseUrl || !serviceKey || !vapidPublic || !vapidPrivate) return json(500, { error: 'missing configuration' })
  webpush.setVapidDetails(env('VAPID_SUBJECT') ?? 'mailto:admin@example.com', vapidPublic, vapidPrivate)

  const db = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } })
  const now = new Date().toISOString()
  const summary = { alerts: 0, stops: 0, stopErrors: 0, sent: 0, gone: 0, failed: 0, pending: 0 }

  await db.from('push_alerts').delete().lte('expires_at', now)
  const { data, error } = await db
    .from('push_alerts')
    .select('endpoint, subscription, stop_id, stop_name, line, minutes, created_at')
    .gt('expires_at', now)
    .limit(MAX_ROWS)
  if (error) return json(500, { error: 'database error' })
  const rows = (data ?? []) as AlertRow[]
  summary.alerts = rows.length

  const byStop = new Map<string, AlertRow[]>()
  for (const r of rows) {
    const list = byStop.get(r.stop_id)
    if (list) list.push(r)
    else byStop.set(r.stop_id, [r])
  }
  summary.stops = byStop.size

  // borra solo la fila enviada: si el usuario la sustituyó entretanto, created_at ya es otro
  const remove = (r: AlertRow) => db.from('push_alerts').delete().eq('endpoint', r.endpoint).eq('created_at', r.created_at)

  const due: { row: AlertRow; eta: number }[] = []
  await pool([...byStop.entries()], CONCURRENCY, async ([stopId, alerts]) => {
    let etas: Map<string, number>
    try {
      etas = await nextByLine(stopId)
    } catch {
      summary.stopErrors++
      return
    }
    for (const row of alerts) {
      const eta = etas.get(row.line)
      if (eta === undefined || eta >= NO_ETA || eta > row.minutes * 60) summary.pending++
      else due.push({ row, eta })
    }
  })

  await pool(due, CONCURRENCY, async ({ row, eta }) => {
    const mins = Math.round(eta / 60)
    const title = mins < 1 ? `El ${row.line} está llegando` : `El ${row.line} llega en ${mins} min`
    const body = row.stop_name ? `${row.stop_name} (${row.stop_id})` : `Parada ${row.stop_id}`
    try {
      await webpush.sendNotification(row.subscription, JSON.stringify({ title, body, stop: row.stop_id, line: row.line }), {
        TTL: PUSH_TTL_S,
        urgency: 'high',
      })
      summary.sent++
      await remove(row)
    } catch (e) {
      const status = Number(prop(e, 'statusCode'))
      if (status === 404 || status === 410) {
        summary.gone++
        await remove(row)
      } else {
        summary.failed++ // se reintenta en el siguiente ciclo mientras no caduque
      }
    }
  })

  return json(200, summary)
})
