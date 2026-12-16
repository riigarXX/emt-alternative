import { useCallback, useEffect, useRef, useState } from 'react'
import { getBikeStations } from '../lib/api'
import { errorMessage } from '../lib/errors'
import type { BikeStation } from '../lib/types'
import { useVisible } from './useVisible'

export const BIKES_REFRESH_MS = 60000
const CLOCK_MS = 5000

interface BikeState {
  stations: BikeStation[] | null
  t: number // hora de la última respuesta buena
  error: string
}

// Estaciones de BiciMAD mientras `enabled` (capa activa) y la app esté visible: se piden al activar la capa
// y cada minuto. Si un refresco falla se conservan las últimas buenas junto al error.
export function useBikeStations(enabled: boolean) {
  const [state, setState] = useState<BikeState>({ stations: null, t: 0, error: '' })
  const [loading, setLoading] = useState(false)
  const [now, setNow] = useState(Date.now())
  const latest = useRef(0)
  const visible = useVisible()
  const active = enabled && visible

  const refresh = useCallback(async () => {
    const n = ++latest.current
    setLoading(true)
    try {
      const stations = await getBikeStations()
      if (latest.current === n) setState({ stations, t: Date.now(), error: '' })
    } catch (e) {
      if (latest.current === n) setState((s) => ({ ...s, error: errorMessage(e) }))
    } finally {
      if (latest.current === n) setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (!active) return
    refresh()
    const t = setInterval(refresh, BIKES_REFRESH_MS)
    return () => clearInterval(t)
  }, [active, refresh])

  // reloj para el "Actualizado hace X"
  useEffect(() => {
    if (!active) return
    setNow(Date.now())
    const t = setInterval(() => setNow(Date.now()), CLOCK_MS)
    return () => clearInterval(t)
  }, [active])

  return { ...state, loading, now, retry: refresh }
}
