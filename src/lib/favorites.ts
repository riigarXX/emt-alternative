import type { Fav, Slot } from './types'

export const MAX_ALIAS = 40

export const cleanAlias = (v: unknown): string | undefined => {
  const s = typeof v === 'string' ? v.trim().slice(0, MAX_ALIAS).trim() : ''
  return s || undefined
}

// Solo líneas de la parada (si se conocen) y sin repetir; vacío equivale a "todas".
export const cleanOnlyLines = (v: unknown, lines: string[]): string[] | undefined => {
  if (!Array.isArray(v)) return undefined
  const out = [...new Set(v.filter((l): l is string => typeof l === 'string' && (!lines.length || lines.includes(l))))]
  return out.length ? out : undefined
}

export const SLOTS: readonly Slot[] = ['morning', 'afternoon', 'night']

// Solo franjas conocidas, sin repetir y en orden del día; vacío equivale a "no destacar nunca".
export const cleanSlots = (v: unknown): Slot[] | undefined => {
  if (!Array.isArray(v)) return undefined
  const out = SLOTS.filter((s) => v.includes(s))
  return out.length ? out : undefined
}

// Lo que llega de la nube se trata como entrada no fiable: solo se aceptan paradas bien formadas.
export function parseFavs(raw: unknown): Fav[] {
  if (!Array.isArray(raw)) return []
  const seen = new Set<string>()
  const out: Fav[] = []
  for (const x of raw) {
    if (!x || typeof x !== 'object') continue
    const { id, name, lines, alias, onlyLines, slots } = x as Record<string, unknown>
    if (typeof id !== 'string' || !id || seen.has(id)) continue
    seen.add(id)
    const ls = Array.isArray(lines) ? lines.filter((l): l is string => typeof l === 'string') : []
    const fav: Fav = { id, name: typeof name === 'string' ? name : '', lines: ls }
    const a = cleanAlias(alias)
    const only = cleanOnlyLines(onlyLines, ls)
    if (a) fav.alias = a
    if (only) fav.onlyLines = only
    const sl = cleanSlots(slots)
    if (sl) fav.slots = sl
    out.push(fav)
  }
  return out
}

// Orden remoto primero y, detrás, los locales que la nube aún no tiene.
export function mergeFavs(remote: Fav[], local: Fav[]): Fav[] {
  const ids = new Set(remote.map((f) => f.id))
  return [...remote, ...local.filter((f) => !ids.has(f.id))]
}

// Solo se guardan en la nube los campos de un favorito (sin coordenadas ni extras). Los opcionales
// se omiten si no hay valor: así los favoritos de antes no cambian de forma ni provocan subidas.
export const toStored = (favs: Fav[]): Fav[] =>
  favs.map(({ id, name, lines, alias, onlyLines, slots }) => ({
    id,
    name,
    lines: lines || [],
    ...(alias ? { alias } : {}),
    ...(onlyLines?.length ? { onlyLines } : {}),
    ...(slots?.length ? { slots } : {}),
  }))
