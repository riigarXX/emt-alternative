// Líneas a partir del listado de paradas (sin endpoint propio) y su búsqueda por etiqueta.
import { haversine } from './geo'
import { norm } from './api'
import type { LatLon, RouteStop } from './types'

export const MAX_LINE_RESULTS = 6
// Más lejos, la parada "más cercana" de la línea no le sirve al usuario para coger el bus.
export const NEAR_LINE_M = 1500

// Mismo orden que las líneas de cada parada en el proxy: "2" antes que "10", nocturnas y especiales detrás.
const byLabel = new Intl.Collator('es', { numeric: true }).compare

export function allLines(stops: { lines: string[] }[]): string[] {
  const set = new Set<string>()
  for (const s of stops) for (const l of s.lines) set.add(l)
  return [...set].sort(byLabel)
}

// Sin mayúsculas ni espacios ("n 2" es la N2); primero la coincidencia exacta y luego las que empiezan igual.
export function searchLines(lines: string[], q: string, limit = MAX_LINE_RESULTS): string[] {
  const t = norm(q).replace(/\s+/g, '')
  if (!t) return []
  const exact = lines.filter((l) => norm(l) === t)
  const pref = lines.filter((l) => norm(l) !== t && norm(l).startsWith(t))
  return [...exact, ...pref].slice(0, limit)
}

// Índice de la parada del recorrido más cercana a `pos` (-1 si ninguna tiene coordenadas).
export function nearestRouteStop(stops: RouteStop[], pos: LatLon): { idx: number; dist: number } {
  let idx = -1
  let dist = Infinity
  stops.forEach((s, i) => {
    if (!s.pos) return
    const d = haversine(pos, s.pos)
    if (d < dist) {
      idx = i
      dist = d
    }
  })
  return { idx, dist }
}
