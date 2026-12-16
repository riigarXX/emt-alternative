// Edge Function de Supabase (Deno): envía los avisos de llegada por Web Push, tanto los únicos
// (tabla push_alerts, 0003) como los programados (tabla push_schedules, 0005).
// La llama el cron `push-alerts` (ver supabase/migrations/0005_push_schedules.sql) cada 30 s.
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

type Subscription = { endpoint: string; keys: { p256dh: string; auth: string } }

interface AlertRow {
  endpoint: string
  subscription: Subscription
  stop_id: string
  stop_name: string
  line: string
  minutes: number
  created_at: string
}

// Fila de push_schedules_due (0005): la ventana ya está activa ahora y no ha avisado hoy; la
// regla vive en SQL (push_schedule_active), la misma que usa el cron para decidir si llamar.
interface ScheduleRow {
  id: string
  endpoint: string
  subscription: Subscription
  stop_id: string
  stop_name: string
  line: string
  minutes: number
  last_fired_on: string | null
  local_date: string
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

const isDue = (eta: number | undefined, minutes: number): eta is number =>
  eta !== undefined && eta < NO_ETA && eta <= minutes * 60

function message(line: string, stopId: string, stopName: string, eta: number) {
  const mins = Math.round(eta / 60)
  return {
    title: mins < 1 ? `El ${line} está llegando` : `El ${line} llega en ${mins} min`,
    body: stopName ? `${stopName} (${stopId})` : `Parada ${stopId}`,
  }
}

// Suscripción caducada o anulada (el servicio push ya no la acepta).
const isGone = (e: unknown) => {
  const status = Number(prop(e, 'statusCode'))
  return status === 404 || status === 410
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
  const summary = {
    alerts: 0,
    stops: 0,
    stopErrors: 0,
    sent: 0,
    gone: 0,
    failed: 0,
    pending: 0,
    schedules: 0,
    schedulesSent: 0,
    schedulesGone: 0,
    schedulesFailed: 0,
    schedulesPending: 0,
  }

  await db.from('push_alerts').delete().lte('expires_at', now)
  const [alertsRes, schedulesRes] = await Promise.all([
    db
      .from('push_alerts')
      .select('endpoint, subscription, stop_id, stop_name, line, minutes, created_at')
      .gt('expires_at', now)
      .limit(MAX_ROWS),
    db.rpc('push_schedules_due', { p_limit: MAX_ROWS }),
  ])
  if (alertsRes.error || schedulesRes.error) return json(500, { error: 'database error' })
  const alerts = (alertsRes.data ?? []) as AlertRow[]
  const schedules = (schedulesRes.data ?? []) as ScheduleRow[]
  summary.alerts = alerts.length
  summary.schedules = schedules.length

  // una sola petición de tiempos por parada, compartida entre avisos únicos y programados
  const stopIds = [...new Set([...alerts.map((r) => r.stop_id), ...schedules.map((r) => r.stop_id)])]
  summary.stops = stopIds.length
  const etasByStop = new Map<string, Map<string, number>>()
  await pool(stopIds, CONCURRENCY, async (stopId) => {
    try {
      etasByStop.set(stopId, await nextByLine(stopId))
    } catch {
      summary.stopErrors++
    }
  })
  const etaOf = (stopId: string, line: string) => etasByStop.get(stopId)?.get(line)

  // borra solo la fila enviada: si el usuario la sustituyó entretanto, created_at ya es otro
  const removeAlert = (r: AlertRow) => db.from('push_alerts').delete().eq('endpoint', r.endpoint).eq('created_at', r.created_at)
  // una suscripción muerta no recibirá nada más: fuera su aviso único y sus horarios
  const dead = new Set<string>()
  const forget = async (endpoint: string) => {
    dead.add(endpoint)
    await Promise.all([
      db.from('push_alerts').delete().eq('endpoint', endpoint),
      db.from('push_schedules').delete().eq('endpoint', endpoint),
    ])
  }
  const send = (sub: Subscription, payload: Record<string, string>) =>
    webpush.sendNotification(sub, JSON.stringify(payload), { TTL: PUSH_TTL_S, urgency: 'high' })

  /* ---------- avisos únicos ---------- */
  const dueAlerts: { row: AlertRow; eta: number }[] = []
  for (const row of alerts) {
    if (!etasByStop.has(row.stop_id)) continue // sin tiempos de su parada: se reintenta en el siguiente ciclo
    const eta = etaOf(row.stop_id, row.line)
    if (isDue(eta, row.minutes)) dueAlerts.push({ row, eta })
    else summary.pending++
  }
  // mismo dispositivo, parada y línea: si ya ha llegado el aviso único no se repite con el programado
  const delivered = new Set<string>()
  const key = (endpoint: string, stopId: string, line: string) => `${endpoint}|${stopId}|${line}`

  await pool(dueAlerts, CONCURRENCY, async ({ row, eta }) => {
    try {
      await send(row.subscription, { ...message(row.line, row.stop_id, row.stop_name, eta), stop: row.stop_id, line: row.line })
      summary.sent++
      delivered.add(key(row.endpoint, row.stop_id, row.line))
      await removeAlert(row)
    } catch (e) {
      if (isGone(e)) {
        summary.gone++
        await forget(row.endpoint)
      } else {
        summary.failed++ // se reintenta en el siguiente ciclo mientras no caduque
      }
    }
  })

  /* ---------- avisos programados ---------- */
  const dueSchedules: { row: ScheduleRow; eta: number }[] = []
  for (const row of schedules) {
    if (!etasByStop.has(row.stop_id)) continue
    const eta = etaOf(row.stop_id, row.line)
    if (isDue(eta, row.minutes)) dueSchedules.push({ row, eta })
    else summary.schedulesPending++
  }

  await pool(dueSchedules, CONCURRENCY, async ({ row, eta }) => {
    if (dead.has(row.endpoint)) return
    // Se marca antes de enviar y solo si nadie lo ha marcado ya hoy: si dos ejecuciones del cron
    // se solapan, solo una envía.
    const previous = row.last_fired_on
    const claim = db.from('push_schedules').update({ last_fired_on: row.local_date }).eq('id', row.id)
    const { data: claimed, error } = await (previous === null ? claim.is('last_fired_on', null) : claim.eq('last_fired_on', previous)).select('id')
    if (error || !claimed?.length) return
    if (delivered.has(key(row.endpoint, row.stop_id, row.line))) {
      summary.schedulesSent++
      return
    }
    try {
      await send(row.subscription, {
        ...message(row.line, row.stop_id, row.stop_name, eta),
        stop: row.stop_id,
        line: row.line,
        kind: 'schedule',
      })
      summary.schedulesSent++
    } catch (e) {
      if (isGone(e)) {
        summary.schedulesGone++
        await forget(row.endpoint)
      } else {
        summary.schedulesFailed++
        // se deshace la marca para reintentarlo en el siguiente ciclo mientras siga la ventana
        await db.from('push_schedules').update({ last_fired_on: previous }).eq('id', row.id).eq('last_fired_on', row.local_date)
      }
    }
  })

  return json(200, summary)
})
