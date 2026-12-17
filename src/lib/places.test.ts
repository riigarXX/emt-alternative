import { afterEach, describe, expect, it, vi } from 'vitest'
import { addTripRecent, endKey, MAX_TRIP_RECENTS, parsePlace, parseTripRecents, resolvePlace, searchPlaces, stopEnd, type FixedEnd } from './places'

const sol = { id: 'BTN_283274', label: 'Puerta del Sol', sublabel: '28013 Madrid', type: 'toponimo', lat: 40.417, lon: -3.703 }
const street = { id: '280790005778', label: 'Plaza Puerta del Sol', sublabel: '28013 Madrid', type: 'callejero', lat: null, lon: null }

const respond = (body: unknown, status = 200) =>
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify(body), { status }))

afterEach(() => vi.restoreAllMocks())

describe('parsePlace', () => {
  it('valida lo que llega del proxy', () => {
    expect(parsePlace(sol)).toEqual(sol)
    expect(parsePlace(street)).toEqual(street)
    expect(parsePlace({ ...sol, lat: 40.4, lon: 'x' })).toMatchObject({ lat: null, lon: null })
    expect(parsePlace({ ...sol, id: '' })).toBeNull()
    expect(parsePlace({ ...sol, label: 3 })).toBeNull()
    expect(parsePlace(null)).toBeNull()
  })
})

describe('searchPlaces y resolvePlace', () => {
  it('pide al proxy y descarta lo que no vale', async () => {
    const f = respond({ data: [sol, { id: 'x' }, street] })
    expect(await searchPlaces('puerta del sol')).toEqual([sol, street])
    expect(String(f.mock.calls[0][0])).toBe('/api/geo?q=puerta+del+sol')
  })

  it('un error del proxy llega con su mensaje', async () => {
    respond({ error: 'El buscador de direcciones no responde' }, 502)
    await expect(searchPlaces('sol mayor')).rejects.toThrow('El buscador de direcciones no responde')
  })

  it('con coordenadas no pide nada; sin ellas usa find', async () => {
    const f = respond({ data: { ...street, lat: 40.4168, lon: -3.7038 } })
    expect(await resolvePlace({ ...sol })).toMatchObject({ lat: 40.417 })
    expect(f).not.toHaveBeenCalled()
    expect(await resolvePlace(street)).toMatchObject({ id: street.id, lat: 40.4168, lon: -3.7038 })
    expect(String(f.mock.calls[0][0])).toBe('/api/geo?id=280790005778&type=callejero')
  })
})

describe('destinos recientes', () => {
  const a: FixedEnd = { kind: 'place', id: 'a', label: 'A', sublabel: '', lat: 40.4, lon: -3.7 }
  const b: FixedEnd = { kind: 'stop', id: '72', label: 'Cibeles', sublabel: 'Parada 72', lines: ['1'], lat: 40.41, lon: -3.69 }

  it('el último primero, sin repetir y con tope', () => {
    expect(addTripRecent([a, b], b)).toEqual([b, a])
    const many = Array.from({ length: 10 }, (_, i) => ({ ...a, id: `p${i}` }))
    expect(many.reduce((l, e) => addTripRecent(l, e), [] as FixedEnd[])).toHaveLength(MAX_TRIP_RECENTS)
  })

  it('solo acepta extremos bien formados', () => {
    expect(parseTripRecents([a, b, a, { kind: 'me' }, { ...a, id: 'z', lat: 0 }, null, 'x'])).toEqual([a, b])
    expect(parseTripRecents('nada')).toEqual([])
  })

  it('stopEnd exige coordenadas', () => {
    expect(stopEnd({ id: '72', name: 'Cibeles', lines: ['1'], lat: 40.41, lon: -3.69 })).toEqual(b)
    expect(stopEnd({ id: '72', name: 'Cibeles', lines: [] })).toBeNull()
    expect(endKey(b)).toBe('stop:72')
    expect(endKey({ kind: 'me' })).toBe('me')
  })
})
