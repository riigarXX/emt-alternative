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

// Proyección de p sobre el segmento a-b en un plano local (a escala de ciudad el error es despreciable).
// d: metros de p al segmento; k: fracción del segmento (0 en a, 1 en b) donde cae la proyección.
export function projectOnSegment(p: LatLon, a: LatLon, b: LatLon): { d: number; k: number } {
  const kx = 111320 * Math.cos(rad(p.lat))
  const ky = 110574
  const ax = (a.lon - p.lon) * kx
  const ay = (a.lat - p.lat) * ky
  const dx = (b.lon - a.lon) * kx
  const dy = (b.lat - a.lat) * ky
  const len2 = dx * dx + dy * dy
  const k = len2 > 0 ? Math.min(1, Math.max(0, -(ax * dx + ay * dy) / len2)) : 0
  return { d: Math.hypot(ax + k * dx, ay + k * dy), k }
}
