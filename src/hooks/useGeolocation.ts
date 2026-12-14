import { useCallback, useRef, useState } from 'react'
import type { GeoPos, GeoState } from '../lib/types'

const GEO_OPTIONS: PositionOptions = { enableHighAccuracy: true, timeout: 12000, maximumAge: 15000 }

export type Geolocation = GeoState & { request: () => Promise<GeoPos | null> }

// La ubicación solo se pide cuando alguien llama a request().
export function useGeolocation(): Geolocation {
  const [geo, setGeo] = useState<GeoState>({ status: 'idle', pos: null })
  const latest = useRef(0)

  const request = useCallback(
    () =>
      new Promise<GeoPos | null>((resolve) => {
        if (!navigator.geolocation || !window.isSecureContext) {
          setGeo({ status: 'unsupported', pos: null })
          return resolve(null)
        }
        const n = ++latest.current
        setGeo((g) => ({ ...g, status: 'loading' }))
        navigator.geolocation.getCurrentPosition(
          ({ coords }) => {
            if (n !== latest.current) return resolve(null)
            const pos = { lat: coords.latitude, lon: coords.longitude, accuracy: coords.accuracy }
            setGeo({ status: 'ok', pos })
            resolve(pos)
          },
          (e) => {
            if (n !== latest.current) return resolve(null)
            const denied = e.code === 1
            // si falla un refresco se conserva la última posición; si se retira el permiso, no
            setGeo((g) => ({ status: denied ? 'denied' : 'error', pos: denied ? null : g.pos }))
            resolve(null)
          },
          GEO_OPTIONS
        )
      }),
    []
  )

  return { ...geo, request }
}
