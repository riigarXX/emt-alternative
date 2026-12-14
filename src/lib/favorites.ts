import type { Stop } from './types'

// Lo que llega de la nube se trata como entrada no fiable: solo se aceptan paradas bien formadas.
export function parseFavs(raw: unknown): Stop[] {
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
  return out
}

// Orden remoto primero y, detrás, los locales que la nube aún no tiene.
export function mergeFavs(remote: Stop[], local: Stop[]): Stop[] {
  const ids = new Set(remote.map((f) => f.id))
  return [...remote, ...local.filter((f) => !ids.has(f.id))]
}

// Solo se guardan en la nube los campos de un favorito (sin coordenadas ni extras).
export const toStored = (favs: Stop[]): Stop[] => favs.map(({ id, name, lines }) => ({ id, name, lines: lines || [] }))
