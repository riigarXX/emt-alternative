import type { Stop } from './types'

export const MAX_RECENTS = 8

// Lo guardado puede venir de otra versión de la app: solo se aceptan paradas bien formadas.
export function parseRecents(raw: unknown): Stop[] {
  if (!Array.isArray(raw)) return []
  const seen = new Set<string>()
  const out: Stop[] = []
  for (const x of raw) {
    if (!x || typeof x !== 'object') continue
    const { id, name, lines } = x as Record<string, unknown>
    if (typeof id !== 'string' || !id || seen.has(id)) continue
    seen.add(id)
    out.push({
      id,
      name: typeof name === 'string' ? name : '',
      lines: Array.isArray(lines) ? lines.filter((l): l is string => typeof l === 'string') : [],
    })
  }
  return out.slice(0, MAX_RECENTS)
}

// La más reciente primero; si ya estaba, sube al principio. Sin coordenadas ni distancia.
export function addRecent(list: Stop[], { id, name, lines }: Stop, max = MAX_RECENTS): Stop[] {
  return [{ id, name, lines: lines || [] }, ...list.filter((s) => s.id !== id)].slice(0, max)
}
