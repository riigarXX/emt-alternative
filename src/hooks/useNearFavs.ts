import { useEffect, useMemo, useState } from 'react'
import { getStops } from '../lib/api'
import type { Fav, GeoPos, LatLon } from '../lib/types'
import type { Geolocation } from './useGeolocation'

// Sin la API de permisos no se sabe si pedir la ubicación abriría el diálogo: en ese caso no se pide.
async function geoGranted(): Promise<boolean> {
  try {
    return (await navigator.permissions?.query({ name: 'geolocation' }))?.state === 'granted'
  } catch {
    return false
  }
}

/*
 * Posición y coordenadas para destacar los favoritos cercanos, sin pedir nunca permiso: solo se
 * localiza si el permiso ya estaba concedido (o si la app ya tenía una posición de antes).
 * Las coordenadas salen del listado de paradas, que solo se carga cuando hay posición.
 */
export function useNearFavs(favs: Fav[], geo: Geolocation): { pos: GeoPos | null; coords: ReadonlyMap<string, LatLon> } {
  const { pos, request } = geo
  const hasFavs = favs.length > 0

  useEffect(() => {
    if (!hasFavs) return
    let alive = true
    void geoGranted().then((ok) => { if (alive && ok) void request() })
    return () => { alive = false }
  }, [hasFavs, request])

  const [stops, setStops] = useState<{ id: string; lat?: number; lon?: number }[] | null>(null)
  const needStops = Boolean(pos) && hasFavs && !stops
  useEffect(() => {
    if (!needStops) return
    let alive = true
    getStops().then((s) => alive && setStops(s)).catch(() => {}) // sin listado no hay cercanía; el resto sigue igual
    return () => { alive = false }
  }, [needStops])

  const ids = favs.map((f) => f.id).join(',')
  const coords = useMemo(() => {
    const want = new Set(ids.split(','))
    const m = new Map<string, LatLon>()
    for (const s of stops ?? []) {
      if (want.has(s.id) && s.lat !== undefined && s.lon !== undefined) m.set(s.id, { lat: s.lat, lon: s.lon })
    }
    return m
  }, [stops, ids])

  return { pos, coords }
}
