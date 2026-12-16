import { haversine } from './geo'
import type { Fav, LatLon, Slot } from './types'

// Un favorito está "cerca" si queda a esta distancia o menos de la posición del usuario.
export const NEAR_M = 400

export const SLOT_LABEL: Record<Slot, string> = {
  morning: 'Por la mañana',
  afternoon: 'Por la tarde',
  night: 'Por la noche',
}

// Mañana 6–12, tarde 12–20, noche 20–6 (hora local; el borde inferior pertenece a la franja).
export function slotAt(d: Date): Slot {
  const h = d.getHours()
  return h >= 6 && h < 12 ? 'morning' : h >= 12 && h < 20 ? 'afternoon' : 'night'
}

export type Highlight = { kind: 'near'; dist: number } | { kind: 'slot'; slot: Slot }

export interface Ranked<T extends Fav = Fav> {
  fav: T
  reason?: Highlight
}

export interface Context {
  now: Date
  pos?: LatLon | null
  // coordenadas por id de parada (los favoritos no las guardan)
  coords?: ReadonlyMap<string, LatLon>
}

/*
 * Orden de presentación de los favoritos: primero los cercanos (del más próximo al más lejano),
 * después los de la franja actual y al final el resto, ambos grupos en el orden del usuario.
 * Un favorito cercano y de la franja cuenta como cercano. No modifica la lista recibida.
 */
export function contextualOrder<T extends Fav>(favs: T[], { now, pos, coords }: Context): Ranked<T>[] {
  const slot = slotAt(now)
  const near: { fav: T; dist: number }[] = []
  const inSlot: Ranked<T>[] = []
  const rest: Ranked<T>[] = []
  for (const fav of favs) {
    const c = pos ? coords?.get(fav.id) : undefined
    const dist = c && pos ? haversine(pos, c) : NaN
    if (dist <= NEAR_M) near.push({ fav, dist })
    else if (Array.isArray(fav.slots) && fav.slots.includes(slot)) inSlot.push({ fav, reason: { kind: 'slot', slot } })
    else rest.push({ fav })
  }
  // sort es estable: a igual distancia se respeta el orden del usuario
  near.sort((a, b) => a.dist - b.dist)
  return [...near.map(({ fav, dist }) => ({ fav, reason: { kind: 'near', dist } as const })), ...inSlot, ...rest]
}

/*
 * Mantiene el orden de `prev` con los datos de `next`: lo que ya no está se quita y lo nuevo va al
 * final. Sirve para congelar la lista mientras el usuario interactúa con una tarjeta.
 */
export function keepOrder<T extends Fav>(prev: Ranked<T>[], next: Ranked<T>[]): Ranked<T>[] {
  const byId = new Map(next.map((r) => [r.fav.id, r]))
  const kept = prev.flatMap((r) => {
    const n = byId.get(r.fav.id)
    return n ? [{ fav: n.fav, reason: r.reason }] : []
  })
  const ids = new Set(kept.map((r) => r.fav.id))
  return [...kept, ...next.filter((r) => !ids.has(r.fav.id))]
}
