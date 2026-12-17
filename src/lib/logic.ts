// Lógica pura (sin DOM ni React): paradas por posición y cuenta atrás.
import { haversine } from './geo'
import type { LatLon } from './types'

export const SOL: LatLon = { lat: 40.4169, lon: -3.7035 }
const FAR_M = 5000
export const NO_ETA = 999999
// Margen de tres refrescos. Pasado ese tiempo sin datos nuevos la cuenta atrás se congela:
// seguir descontando haría parecer en vivo una estimación que ya nadie ha confirmado.
export const MAX_EXTRAPOLATE_MS = 60000
// Hasta estos segundos el bus se da por llegando: «Ahora».
export const NOW_S = 30

// Segundos que faltan ahora para un ETA recibido en el instante `t`.
export function liveEta(eta: number, t: number, now: number): number {
  if (!Number.isFinite(eta) || eta >= NO_ETA) return eta
  const elapsed = Math.min(MAX_EXTRAPOLATE_MS, Math.max(0, now - t || 0))
  return Math.max(0, Math.round(eta - elapsed / 1000))
}

// Avisos de la cuenta atrás: al bajar de 1 minuto y al pasar a «Ahora».
export type CountdownCue = 'minute' | 'now'

// Aviso que toca al pasar la cuenta atrás de `prev` a `sec` segundos. Sin lectura anterior válida (recién
// abierta, o el bus no figuraba) no hay aviso: lo que ya había pasado al abrir no se repite.
export function countdownCue(prev: number | undefined, sec: number): CountdownCue | null {
  const valid = (x: number | undefined): x is number => x !== undefined && Number.isFinite(x) && x < NO_ETA
  if (!valid(prev) || !valid(sec)) return null
  if (sec <= NOW_S && prev > NOW_S) return 'now'
  if (sec < 60 && prev >= 60) return 'minute'
  return null
}

// Sirven para paradas y para estaciones de BiciMAD: cualquier cosa con posición (quizá ausente).
type MaybeLocated = { lat?: number; lon?: number }
type Located<T> = T & LatLon
type WithDist<T> = Located<T> & { dist: number }

const located = <T extends MaybeLocated>(s: T): s is Located<T> => Number.isFinite(s.lat) && Number.isFinite(s.lon)
const withDist = <T extends MaybeLocated>(list: Located<T>[], from: LatLon): WithDist<T>[] =>
  list.map((s) => ({ ...s, dist: haversine(from, s) })).sort((a, b) => a.dist - b.dist)

export function nearestStops<T extends MaybeLocated>(list: T[], pos: LatLon, limit = 20): WithDist<T>[] {
  return withDist(list.filter(located), pos).slice(0, limit)
}

export const isFar = (nearest: { dist: number }[]) => nearest.length > 0 && nearest[0].dist > FAR_M

export interface Bounds {
  south: number
  west: number
  north: number
  east: number
}

// Paradas dentro del rectángulo visible. Si superan el límite, ganan las más centradas.
export function stopsInBounds<T extends MaybeLocated>(list: T[], { south, west, north, east }: Bounds, center: LatLon, limit: number) {
  const inside = list.filter(located).filter((s) => s.lat >= south && s.lat <= north && s.lon >= west && s.lon <= east)
  return {
    total: inside.length,
    stops: inside.length > limit ? withDist(inside, center).slice(0, limit) : inside,
  }
}
