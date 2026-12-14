import type { LatLon } from './types'

type MaybePos = { lat?: number; lon?: number } | null | undefined

const rad = (d: number) => (d * Math.PI) / 180

// Distancia en metros. Sin alguno de los puntos devuelve 400 (valor neutro para las estimaciones).
export function haversine(a: MaybePos, b: MaybePos): number {
  if (!a || !b) return 400
  const R = 6371000
  const dLat = rad((b.lat ?? NaN) - (a.lat ?? NaN))
  const dLon = rad((b.lon ?? NaN) - (a.lon ?? NaN))
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat ?? NaN)) * Math.cos(rad(b.lat ?? NaN)) * Math.sin(dLon / 2) ** 2
  return 2 * R * Math.asin(Math.sqrt(h))
}

// Coordenadas GeoJSON [lon, lat] validadas: la EMT a veces manda [0, 0] o valores vacíos.
export function validPoint(c: unknown): LatLon | null {
  if (!Array.isArray(c) || c.length < 2) return null
  const lon = Number(c[0])
  const lat = Number(c[1])
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null
  if ((lat === 0 && lon === 0) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null
  return { lat, lon }
}
