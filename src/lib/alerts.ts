import type { ArrivalAlert } from './types'

export const ALERT_MINUTES = [2, 3, 5] as const
export const DEFAULT_ALERT_MINUTES = 3
export const ALERT_TTL_MS = 60 * 60 * 1000
export const ALERT_BUZZ = [200, 100, 200, 100, 300]

export const isStopId = (v: unknown): v is string => typeof v === 'string' && /^\d{1,6}$/.test(v)

// localStorage puede venir de otra versión o estar manipulado: solo se acepta un aviso bien formado.
export function parseAlert(raw: unknown): ArrivalAlert | null {
  if (!raw || typeof raw !== 'object') return null
  const { stopId, stopName, line, minutes, at, push } = raw as Record<string, unknown>
  if (!isStopId(stopId) || typeof line !== 'string' || !line) return null
  if (typeof minutes !== 'number' || !(ALERT_MINUTES as readonly number[]).includes(minutes)) return null
  if (typeof at !== 'number' || !Number.isFinite(at)) return null
  return { stopId, stopName: typeof stopName === 'string' ? stopName : '', line, minutes, at, push: push === true }
}

export const notificationsSupported = () => typeof window !== 'undefined' && 'Notification' in window

const isIos = () =>
  /iPad|iPhone|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1)

const isStandalone = () =>
  (navigator as Navigator & { standalone?: boolean }).standalone === true ||
  window.matchMedia?.('(display-mode: standalone)').matches === true

// Safari en iPhone solo expone Notification con la app instalada en la pantalla de inicio (iOS 16.4+).
export const needsIosInstall = () =>
  typeof window !== 'undefined' && !notificationsSupported() && isIos() && !isStandalone()

export const notificationPermission = (): NotificationPermission | 'unsupported' =>
  notificationsSupported() ? Notification.permission : 'unsupported'

// Debe llamarse dentro del gesto del usuario (el navegador ignora la petición si no).
export async function askNotificationPermission(): Promise<NotificationPermission | 'unsupported'> {
  if (!notificationsSupported()) return 'unsupported'
  if (Notification.permission !== 'default') return Notification.permission
  try {
    return await Notification.requestPermission()
  } catch {
    return Notification.permission
  }
}

// Con service worker la notificación puede abrir la app al pulsarla (ver notificationclick en sw.js).
// En Android `new Notification` lanza error, por eso es solo el respaldo sin service worker.
export async function showAlertNotification(title: string, body: string, stopId: string): Promise<void> {
  if (!notificationsSupported() || Notification.permission !== 'granted') return
  const options: NotificationOptions = { body, icon: '/icon-192.png', tag: 'bus-alert', data: { stop: stopId } }
  try {
    const reg = await navigator.serviceWorker?.getRegistration()
    if (reg) return await reg.showNotification(title, options)
  } catch {
    // se intenta la notificación directa
  }
  try {
    new Notification(title, options)
  } catch {
    // sin notificación del sistema: queda el aviso dentro de la app
  }
}
