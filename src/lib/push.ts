import { askNotificationPermission } from './alerts'
import { parseScheduleRow } from './schedules'
import { supabase } from './supabase'
import type { ArrivalAlert, Schedule } from './types'

// Clave pública VAPID del servidor de avisos (pública por diseño: el navegador la necesita para
// suscribirse). VITE_VAPID_PUBLIC_KEY permite cambiarla; vacía desactiva los avisos en segundo plano.
const DEFAULT_VAPID_KEY = 'BJ67oYBcIl4N6E6XSVUxsFS_wdmdiR-mSE2pYtRepXsqpIajMHGOCcH0aIhGIHpIi9P0vDzi7UkroXqIP2K7JTo'
const VAPID_KEY = (import.meta.env.VITE_VAPID_PUBLIC_KEY ?? DEFAULT_VAPID_KEY).trim()
const TIMEOUT_MS = 10000

// Marca que deja el service worker al recibir un push (ver sw.js): así la app, al abrirse
// después, sabe que el aviso ya llegó aunque no estuviera viva para recibir el mensaje.
const STATE_CACHE = 'bus-alert-state'
const FIRED_URL = '/__alert-fired'

// Hay servidor de avisos (Supabase y clave VAPID), lo soporte o no este navegador.
export const pushConfigured = (): boolean => Boolean(supabase && VAPID_KEY)

// En iPhone, PushManager solo existe con la app instalada en la pantalla de inicio (iOS 16.4+).
export const pushAvailable = (): boolean =>
  pushConfigured() &&
  typeof window !== 'undefined' &&
  'serviceWorker' in navigator &&
  'PushManager' in window &&
  'Notification' in window

function keyBytes(b64url: string): Uint8Array<ArrayBuffer> {
  const b64 = (b64url + '='.repeat((4 - (b64url.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/')
  const bin = atob(b64)
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

const sameKey = (a: ArrayBuffer | null, b: Uint8Array): boolean => {
  if (!a || a.byteLength !== b.length) return false
  const x = new Uint8Array(a)
  return x.every((v, i) => v === b[i])
}

// subscribe() puede quedarse colgado sin servicio push (algunos navegadores sin Google Play).
function withTimeout<T>(p: Promise<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('timeout')), TIMEOUT_MS)
    p.then(resolve, reject).finally(() => clearTimeout(t))
  })
}

async function registration(): Promise<ServiceWorkerRegistration | null> {
  return (await navigator.serviceWorker.getRegistration()) ?? null
}

async function subscription(create: boolean): Promise<PushSubscription | null> {
  const reg = await registration()
  if (!reg) return null
  const key = keyBytes(VAPID_KEY)
  const current = await reg.pushManager.getSubscription()
  if (current && sameKey(current.options.applicationServerKey, key)) return current
  if (!create) return current
  // con otra clave VAPID el navegador no deja suscribirse de nuevo sin anular la anterior
  if (current) await current.unsubscribe()
  return withTimeout(reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key }))
}

// Las operaciones van en fila para que el servidor acabe en el estado de la última acción del usuario.
let queue: Promise<unknown> = Promise.resolve()
const enqueue = <T>(op: () => Promise<T>): Promise<T> => {
  const run = queue.then(op, op)
  queue = run.catch(() => undefined)
  return run
}

// Registra el aviso en el servidor; true si llegará en segundo plano. Cualquier fallo deja solo
// el aviso dentro de la app (useArrivalAlert), que sigue funcionando igual.
export function registerPushAlert(alert: ArrivalAlert): Promise<boolean> {
  if (!pushAvailable() || Notification.permission !== 'granted') return Promise.resolve(false)
  return enqueue(async () => {
    const sub = await subscription(true)
    if (!sub || !supabase) return false
    const sb = await supabase
    const { error } = await sb.rpc('push_alert_set', {
      p_subscription: sub.toJSON(),
      p_stop: alert.stopId,
      p_stop_name: alert.stopName.slice(0, 200),
      p_line: alert.line,
      p_minutes: alert.minutes,
    })
    return !error
  }).catch(() => false)
}

// Borra el aviso de este dispositivo en el servidor (cancelado, caducado o ya avisado por la app).
export function cancelPushAlert(): void {
  if (!pushAvailable()) return
  void enqueue(async () => {
    const sub = await subscription(false)
    if (!sub || !supabase) return
    const sb = await supabase
    await sb.rpc('push_alert_cancel', { p_endpoint: sub.endpoint })
  }).catch(() => undefined)
}

/* ---------- Avisos programados (recurrentes, ver supabase/migrations/0005_push_schedules.sql) ---------- */
// Van ligados a la suscripción push de este dispositivo (su endpoint es la clave), no a la cuenta.

export type ScheduleInput = Pick<Schedule, 'stopId' | 'stopName' | 'line' | 'minutes' | 'days' | 'start' | 'end'>

// Error con un mensaje apto para mostrarlo tal cual.
export class ScheduleError extends Error {}

const SAVE_FAILED = 'No se pudo guardar el aviso programado. Inténtalo de nuevo.'

// Los de este dispositivo; vacío si aún no hay suscripción (nunca se ha guardado ninguno).
export function listSchedules(): Promise<Schedule[]> {
  if (!pushAvailable() || Notification.permission !== 'granted') return Promise.resolve([])
  return enqueue(async () => {
    const sub = await subscription(false)
    if (!sub || !supabase) return []
    const sb = await supabase
    const { data, error } = await sb.rpc('push_schedule_list', { p_endpoint: sub.endpoint })
    if (error) throw new Error('push_schedule_list')
    return (Array.isArray(data) ? data : []).map(parseScheduleRow).filter((s): s is Schedule => s !== null)
  })
}

// Debe llamarse dentro del toque del usuario: si aún no hay permiso de notificaciones, se pide aquí.
export function saveSchedule(input: ScheduleInput): Promise<void> {
  if (!pushAvailable()) return Promise.reject(new ScheduleError('Este dispositivo no admite avisos programados.'))
  const permission = askNotificationPermission()
  return enqueue(async () => {
    if ((await permission) !== 'granted') {
      throw new ScheduleError('Sin permiso para las notificaciones no se pueden programar avisos.')
    }
    const sub = await subscription(true)
    if (!sub || !supabase) throw new ScheduleError(SAVE_FAILED)
    const sb = await supabase
    const { error } = await sb.rpc('push_schedule_set', {
      p_subscription: sub.toJSON(),
      p_id: null,
      p_stop: input.stopId,
      p_stop_name: input.stopName.slice(0, 200),
      p_line: input.line,
      p_minutes: input.minutes,
      p_days: input.days,
      p_start: input.start,
      p_end: input.end,
    })
    if (error) throw new ScheduleError(SAVE_FAILED)
  }).catch((e: unknown) => {
    throw e instanceof ScheduleError ? e : new ScheduleError(SAVE_FAILED)
  })
}

export function deleteSchedule(id: string): Promise<void> {
  if (!pushAvailable()) return Promise.reject(new Error('push'))
  return enqueue(async () => {
    const sub = await subscription(false)
    if (!sub || !supabase) throw new Error('push')
    const sb = await supabase
    const { error } = await sb.rpc('push_schedule_delete', { p_endpoint: sub.endpoint, p_id: id })
    if (error) throw new Error('push_schedule_delete')
  })
}

export interface FiredMark {
  stop: string
  line: string
  title: string
  t: number
}

// Lee y borra la marca de aviso recibido por push.
export async function takeFiredMark(): Promise<FiredMark | null> {
  if (typeof caches === 'undefined') return null
  try {
    const cache = await caches.open(STATE_CACHE)
    const res = await cache.match(FIRED_URL)
    if (!res) return null
    await cache.delete(FIRED_URL)
    const d = (await res.json()) as Partial<Record<keyof FiredMark, unknown>>
    if (typeof d.stop !== 'string' || typeof d.line !== 'string' || typeof d.t !== 'number') return null
    return { stop: d.stop, line: d.line, title: typeof d.title === 'string' ? d.title : '', t: d.t }
  } catch {
    return null
  }
}
