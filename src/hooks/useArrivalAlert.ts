import { useEffect, useRef } from 'react'
import { ALERT_BUZZ, ALERT_TTL_MS, showAlertNotification } from '../lib/alerts'
import { getArrivals } from '../lib/api'
import { badgeMinutes, clearBadge, setBadge } from '../lib/badge'
import { buzz } from '../lib/format'
import { NO_ETA } from '../lib/logic'
import type { ArrivalAlert } from '../lib/types'
import { REFRESH_MS } from './useArrivals'

export type AlertOutcome = { type: 'fired'; alert: ArrivalAlert; message: string } | { type: 'expired'; alert: ArrivalAlert }

/*
 * Vigila el aviso de llegada activo desde App, abra o no la parada. Pide sus propios tiempos (aunque
 * la vista de la parada esté pidiendo los mismos) y también en segundo plano, a diferencia de
 * useArrivals. Solo funciona mientras la app sigue viva; con la app congelada o cerrada el aviso llega
 * por Web Push si se pudo registrar en el servidor (lib/push.ts). Si saltan ambos, la notificación
 * comparte `tag` y se sustituye en vez de duplicarse.
 * Mientras vigila, el icono de la app instalada muestra los minutos que faltan (lib/badge.ts); solo se
 * actualiza cuando cambia el número y se quita al saltar, caducar, cancelar o cerrar la app.
 */
export function useArrivalAlert(alert: ArrivalAlert | null, onDone: (o: AlertOutcome) => void) {
  const done = useRef(onDone)
  done.current = onDone

  useEffect(() => {
    if (!alert) {
      clearBadge() // por si la app se cerró de golpe con un aviso activo
      return
    }
    let alive = true
    let busy = false
    let shown: number | null = null
    const finish = (o: AlertOutcome) => {
      if (!alive) return
      alive = false
      done.current(o)
    }

    const left = alert.at + ALERT_TTL_MS - Date.now()
    if (left <= 0) {
      finish({ type: 'expired', alert })
      return
    }

    const check = async () => {
      if (!alive || busy) return
      busy = true
      try {
        const next = (await getArrivals(alert.stopId))[alert.line]?.[0]
        if (!alive) return
        if (!next || !Number.isFinite(next.eta) || next.eta >= NO_ETA || next.eta > alert.minutes * 60) {
          const badge = badgeMinutes(next?.eta)
          if (badge !== null && badge !== shown) {
            shown = badge
            setBadge(badge)
          }
          return
        }
        const mins = Math.round(next.eta / 60)
        const message = mins < 1 ? `El ${alert.line} está llegando` : `El ${alert.line} llega en ${mins} min`
        const where = alert.stopName ? `${alert.stopName} (${alert.stopId})` : `Parada ${alert.stopId}`
        buzz(ALERT_BUZZ)
        void showAlertNotification(message, where, alert.stopId)
        finish({ type: 'fired', alert, message })
      } catch {
        // sin red o la EMT no responde: se reintenta en el siguiente ciclo
      } finally {
        busy = false
      }
    }

    void check()
    const timer = setInterval(() => void check(), REFRESH_MS)
    const expire = setTimeout(() => finish({ type: 'expired', alert }), left)
    const onVisible = () => { if (document.visibilityState === 'visible') void check() }
    // con la app cerrada nadie actualizaría la insignia: mejor quitarla que dejar minutos falsos
    const onHide = () => {
      shown = null // si vuelve de la bfcache, el siguiente ciclo la repone
      clearBadge()
    }
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('pagehide', onHide)
    return () => {
      alive = false
      clearInterval(timer)
      clearTimeout(expire)
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('pagehide', onHide)
      clearBadge()
    }
  }, [alert])
}
