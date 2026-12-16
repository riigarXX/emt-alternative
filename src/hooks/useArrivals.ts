import { useCallback, useEffect, useRef, useState } from 'react'
import { getArrivals } from '../lib/api'
import { loadArrivalsCache, saveArrivals } from '../lib/arrivalsCache'
import { errorMessage } from '../lib/errors'
import type { ArrivalState, Stop } from '../lib/types'
import { useVisible } from './useVisible'

export const REFRESH_MS = 20000

// Tiempos en vivo de varias paradas: { [id]: { lines, t, error } }. Si un refresco falla
// se conservan los últimos datos buenos (y su hora `t`) junto al error. Se arranca con los últimos
// tiempos guardados y su hora real: sin conexión se ven, pero marcados como antiguos.
export function useArrivals(stops: Pick<Stop, 'id'>[], intervalMs = REFRESH_MS) {
  const [data, setData] = useState<Record<string, ArrivalState>>(() => loadArrivalsCache())
  const [busy, setBusy] = useState(false)
  const [now, setNow] = useState(Date.now())
  const latest = useRef<Record<string, number>>({})
  const ids = stops.map((s) => s.id).join(',')

  const refresh = useCallback(async () => {
    setBusy(true)
    await Promise.all(
      (ids ? ids.split(',') : []).map(async (id) => {
        // si mientras tanto se lanzó otra petición para esta parada, esta respuesta ya no vale
        const n = (latest.current[id] = (latest.current[id] || 0) + 1)
        try {
          const lines = await getArrivals(id)
          if (latest.current[id] !== n) return
          const t = Date.now()
          setData((d) => ({ ...d, [id]: { lines, t } }))
          saveArrivals(id, { lines, t })
        } catch (e) {
          if (latest.current[id] === n) setData((d) => ({ ...d, [id]: { ...d[id], error: errorMessage(e) } }))
        }
      })
    )
    setBusy(false)
  }, [ids])

  // En segundo plano no hay peticiones ni reloj; al volver se actualiza al instante.
  const visible = useVisible()

  useEffect(() => {
    if (!visible) return
    refresh()
    const t = setInterval(refresh, intervalMs)
    return () => clearInterval(t)
  }, [refresh, visible, intervalMs])

  useEffect(() => {
    if (!visible) return
    setNow(Date.now())
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [visible])

  return { data, busy, now, refresh }
}
