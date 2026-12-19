import { haversine } from './geo'
import type { Fav, LatLon } from './types'

// Nombre con el que el usuario ve el favorito: el suyo propio si lo tiene.
export const favLabel = (f: Fav) => f.alias || f.name || `Parada ${f.id}`

// 'es' ordena la ñ tras la n y no separa tildes ni mayúsculas; numeric pone "Parada 2" antes que "Parada 10".
const byName = (a: Fav, b: Fav) =>
  favLabel(a).localeCompare(favLabel(b), 'es', { sensitivity: 'base', numeric: true }) ||
  a.id.localeCompare(b.id, 'es', { numeric: true })

// Orden alfabético por el nombre visible; no modifica la lista recibida.
export const sortByName = <T extends Fav>(favs: readonly T[]): T[] => [...favs].sort(byName)

export interface FavDist<T extends Fav = Fav> {
  fav: T
  dist?: number // metros; falta si no se conocen las coordenadas de la parada
}

/*
 * Del más cercano al más lejano. A igual distancia, por nombre; los que no tienen coordenadas
 * (parada fuera del listado o listado aún sin cargar) van al final, también por nombre.
 */
export function sortByDistance<T extends Fav>(favs: readonly T[], pos: LatLon, coords: ReadonlyMap<string, LatLon>): FavDist<T>[] {
  const withDist = favs.map((fav): FavDist<T> => {
    const c = coords.get(fav.id)
    const dist = c ? haversine(pos, c) : NaN
    return Number.isFinite(dist) ? { fav, dist } : { fav }
  })
  return withDist.sort((a, b) => {
    if (a.dist === undefined || b.dist === undefined) {
      if (a.dist !== b.dist) return a.dist === undefined ? 1 : -1
      return byName(a.fav, b.fav)
    }
    return a.dist - b.dist || byName(a.fav, b.fav)
  })
}
