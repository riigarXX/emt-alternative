import { describe, expect, it } from 'vitest'
import { slimBikeStation, slimBikeStations } from './_bicimad'

// Forma documentada de /v1/transport/bicimad/stations/ (campos de más que la app no usa).
const sample = {
  id: 1,
  number: '1a',
  name: 'Puerta del Sol A',
  address: 'Puerta del Sol nº 1',
  activate: 1,
  no_available: 0,
  light: 1,
  total_bases: 30,
  free_bases: 12,
  dock_bikes: 16,
  reservations_count: 0,
  geometry: { type: 'Point', coordinates: [-3.7018341, 40.4172137] },
}

describe('slimBikeStation', () => {
  it('se queda con lo que usa la app', () => {
    expect(slimBikeStation(sample)).toEqual({
      id: '1',
      name: 'Puerta del Sol A',
      address: 'Puerta del Sol nº 1',
      lat: 40.4172137,
      lon: -3.7018341,
      bikes: 16,
      docks: 12,
      total: 30,
      active: true,
    })
  })

  it('acepta otros nombres de campo y números como texto', () => {
    expect(
      slimBikeStation({ idStation: '7', nombre: 'Atocha', latitude: '40.41', longitude: '-3.69', bikes: '3', free_docks: '5', capacity: '10', active: 'true' })
    ).toEqual({ id: '7', name: 'Atocha', address: '', lat: 40.41, lon: -3.69, bikes: 3, docks: 5, total: 10, active: true })
  })

  it('inactiva por activate, no_available o light 3', () => {
    expect(slimBikeStation({ ...sample, activate: 0 })?.active).toBe(false)
    expect(slimBikeStation({ ...sample, no_available: '1' })?.active).toBe(false)
    expect(slimBikeStation({ ...sample, light: 3 })?.active).toBe(false)
    expect(slimBikeStation({ ...sample, activate: undefined, no_available: undefined, light: undefined })?.active).toBe(true)
  })

  it('total nunca menor que bicis + anclajes; contadores no válidos cuentan 0', () => {
    expect(slimBikeStation({ ...sample, total_bases: undefined })?.total).toBe(28)
    expect(slimBikeStation({ ...sample, dock_bikes: -2, free_bases: 'x' })).toMatchObject({ bikes: 0, docks: 0, total: 30 })
  })

  it('sin id o sin coordenadas válidas se descarta', () => {
    expect(slimBikeStation({ ...sample, id: undefined, number: undefined })).toBeNull()
    expect(slimBikeStation({ ...sample, geometry: { coordinates: [0, 0] } })).toBeNull()
    expect(slimBikeStation({ ...sample, geometry: { coordinates: ['a', 'b'] } })).toBeNull()
    expect(slimBikeStation(null)).toBeNull()
    expect(slimBikeStation('x')).toBeNull()
  })

  it('sin nombre usa el id', () => {
    expect(slimBikeStation({ ...sample, name: '' })?.name).toBe('Estación 1')
  })
})

describe('slimBikeStations', () => {
  it('array directo, sin repetidos ni basura', () => {
    const out = slimBikeStations([sample, { ...sample }, { ...sample, id: 2 }, null, { id: 3 }])
    expect(out.map((s) => s.id)).toEqual(['1', '2'])
  })

  it('envuelto en stations (directo o en data[0])', () => {
    expect(slimBikeStations({ stations: [sample] })).toHaveLength(1)
    expect(slimBikeStations([{ stations: [sample] }])).toHaveLength(1)
  })

  it('sin datos: lista vacía', () => {
    expect(slimBikeStations(undefined)).toEqual([])
    expect(slimBikeStations({})).toEqual([])
    expect(slimBikeStations('error')).toEqual([])
  })
})
