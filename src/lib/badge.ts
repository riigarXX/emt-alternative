import { NO_ETA } from './logic'

export const BADGE_MAX = 99

/*
 * Número de la insignia del icono a partir de los segundos estimados del bus vigilado.
 * Se redondea hacia arriba (con 61 s quedan "2 min": mejor no prometer menos de lo que falta) y nunca
 * baja de 1: setAppBadge(0) borra la insignia y el punto sin número no dice nada; además el aviso salta
 * antes de llegar a 0, así que "1" ya significa "está llegando". Sin dato fiable devuelve null: no se toca.
 */
export function badgeMinutes(eta: number | null | undefined): number | null {
  if (typeof eta !== 'number' || !Number.isFinite(eta) || eta >= NO_ETA) return null
  return Math.min(BADGE_MAX, Math.max(1, Math.ceil(eta / 60)))
}

type BadgeNavigator = {
  setAppBadge?: (n?: number) => Promise<void>
  clearAppBadge?: () => Promise<void>
}

const nav = (): BadgeNavigator | null => (typeof navigator === 'undefined' ? null : (navigator as BadgeNavigator))

export const badgeSupported = (n: BadgeNavigator | null = nav()) => !!n && 'setAppBadge' in n

// En iOS (16.4+, app instalada) solo funciona con el permiso de notificaciones concedido; aquí no se
// pide: si falta, la promesa se rechaza o no hace nada y se ignora.
export function setBadge(count: number, n: BadgeNavigator | null = nav()): void {
  if (!badgeSupported(n)) return
  try {
    void n!.setAppBadge!(count)?.catch(() => {})
  } catch {
    // navegador sin soporte real pese a exponer la API
  }
}

export function clearBadge(n: BadgeNavigator | null = nav()): void {
  if (!n || !('clearAppBadge' in n)) return
  try {
    void n.clearAppBadge!()?.catch(() => {})
  } catch {
    // navegador sin soporte real pese a exponer la API
  }
}
