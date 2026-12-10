// Lógica pura (sin DOM ni React): paradas por posición y cuenta atrás.
import { haversine } from './api.js'

export const SOL = { lat: 40.4169, lon: -3.7035 }
const FAR_M = 5000
export const NO_ETA = 999999
// Margen de tres refrescos. Pasado ese tiempo sin datos nuevos la cuenta atrás se congela:
// seguir descontando haría parecer en vivo una estimación que ya nadie ha confirmado.
export const MAX_EXTRAPOLATE_MS = 60000

// Segundos que faltan ahora para un ETA recibido en el instante `t`.
export function liveEta(eta, t, now) {
  if (!Number.isFinite(eta) || eta >= NO_ETA) return eta
  const elapsed = Math.min(MAX_EXTRAPOLATE_MS, Math.max(0, now - t || 0))
  return Math.max(0, Math.round(eta - elapsed / 1000))
}

const located = (s) => Number.isFinite(s.lat) && Number.isFinite(s.lon)
const byDist = (a, b) => a.dist - b.dist
const withDist = (list, from) => list.map((s) => ({ ...s, dist: haversine(from, s) })).sort(byDist)

export function nearestStops(list, pos, limit = 20) {
  return withDist(list.filter(located), pos).slice(0, limit)
}

export const isFar = (nearest) => nearest.length > 0 && nearest[0].dist > FAR_M

// Paradas dentro del rectángulo visible. Si superan el límite, ganan las más centradas.
export function stopsInBounds(list, { south, west, north, east }, center, limit) {
  const inside = list.filter((s) => located(s) && s.lat >= south && s.lat <= north && s.lon >= west && s.lon <= east)
  return {
    total: inside.length,
    stops: inside.length > limit ? withDist(inside, center).slice(0, limit) : inside,
  }
}
