import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  MAX_CACHED_STOPS,
  MAX_CACHE_AGE_MS,
  loadArrivalsCache,
  parseArrivalsCache,
  putArrivals,
  saveArrivals,
  type ArrivalsCache,
  type CachedArrivals,
} from './arrivalsCache'

const NOW = 1_800_000_000_000
const lines = { '27': [{ eta: 120, dist: 400, dest: 'Plaza Castilla', pos: null }] }
const entry = (t: number): CachedArrivals => ({ lines, t })

describe('parseArrivalsCache', () => {
  it('lo que no es un objeto da vacío', () => {
    for (const raw of [null, undefined, 'x', 3, [entry(NOW)]]) expect(parseArrivalsCache(raw, NOW)).toEqual({})
  })

  it('acepta las entradas recientes', () => {
    expect(parseArrivalsCache({ '100': entry(NOW - 1000) }, NOW)).toEqual({ '100': entry(NOW - 1000) })
  })

  it('descarta las de más de 30 min (justo 30 min aún vale)', () => {
    const raw = { justo: entry(NOW - MAX_CACHE_AGE_MS), vieja: entry(NOW - MAX_CACHE_AGE_MS - 1) }
    expect(Object.keys(parseArrivalsCache(raw, NOW))).toEqual(['justo'])
  })

  it('descarta las de hora futura', () => {
    expect(parseArrivalsCache({ a: entry(NOW + 1) }, NOW)).toEqual({})
  })

  it('descarta las mal formadas', () => {
    const raw = {
      a: null,
      b: 'x',
      c: { lines, t: 'ayer' },
      d: { lines, t: NaN },
      e: { lines: [], t: NOW },
      f: { lines: null, t: NOW },
      g: { t: NOW },
      ok: entry(NOW),
    }
    expect(Object.keys(parseArrivalsCache(raw, NOW))).toEqual(['ok'])
  })

  it('se queda solo con lines y t', () => {
    expect(parseArrivalsCache({ a: { ...entry(NOW), extra: 1 } }, NOW)).toEqual({ a: entry(NOW) })
  })
})

describe('putArrivals', () => {
  it('añade o sustituye sin tocar la caché original', () => {
    const cache: ArrivalsCache = { a: entry(1) }
    const r = putArrivals(cache, 'a', entry(5))
    expect(r).toEqual({ a: entry(5) })
    expect(cache).toEqual({ a: entry(1) })
    expect(putArrivals(cache, 'b', entry(2))).toEqual({ a: entry(1), b: entry(2) })
  })

  it('por encima del límite se quedan las más recientes', () => {
    const cache: ArrivalsCache = { a: entry(10), b: entry(30), c: entry(20) }
    expect(Object.keys(putArrivals(cache, 'd', entry(40), 3)).sort()).toEqual(['b', 'c', 'd'])
  })

  it('límite por defecto MAX_CACHED_STOPS', () => {
    const cache: ArrivalsCache = Object.fromEntries(Array.from({ length: MAX_CACHED_STOPS }, (_, i) => [String(i), entry(i)]))
    const r = putArrivals(cache, 'nueva', entry(1000))
    expect(Object.keys(r)).toHaveLength(MAX_CACHED_STOPS)
    expect(r).toHaveProperty('nueva')
    expect(r).not.toHaveProperty('0')
  })
})

describe('saveArrivals y loadArrivalsCache', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  const stubStorage = (initial: Record<string, string> = {}) => {
    const data = new Map(Object.entries(initial))
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => void data.set(k, v),
    })
    return data
  }

  it('guarda y vuelve a leer una parada', () => {
    stubStorage()
    saveArrivals('100', entry(NOW))
    expect(loadArrivalsCache(NOW + 1000)).toEqual({ '100': entry(NOW) })
  })

  it('JSON roto en el almacenamiento da caché vacía', () => {
    stubStorage({ 'bus.arrivalsCache': '{roto' })
    expect(loadArrivalsCache(NOW)).toEqual({})
  })

  it('si no se puede escribir no lanza', () => {
    vi.stubGlobal('localStorage', {
      getItem: () => null,
      setItem: () => {
        throw new Error('QuotaExceededError')
      },
    })
    expect(() => saveArrivals('100', entry(NOW))).not.toThrow()
  })
})
