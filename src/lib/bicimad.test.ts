import { describe, expect, it } from 'vitest'
import { bikeLevel, parseBikeStation, parseBikeStations } from './bicimad'
import { nearestStops } from './logic'

const raw = { id: '1', name: 'Sol', address: 'Puerta del Sol 1', lat: 40.4169, lon: -3.7035, bikes: 5, docks: 19, total: 24, active: true }

describe('parseBikeStation', () => {
  it('estación válida', () => {
    expect(parseBikeStation(raw)).toEqual(raw)
  })

  it('números como texto, sin negativos y total al menos bicis + anclajes', () => {
    expect(parseBikeStation({ ...raw, bikes: '4', docks: -1, total: 2 })).toMatchObject({ bikes: 4, docks: 0, total: 4 })
  })

  it('solo `active: false` la marca inactiva', () => {
    expect(parseBikeStation({ ...raw, active: false })?.active).toBe(false)
    expect(parseBikeStation({ ...raw, active: undefined })?.active).toBe(true)
  })

  it('descarta las que no tienen id o posición válida', () => {
    expect(parseBikeStation({ ...raw, id: '' })).toBeNull()
    expect(parseBikeStation({ ...raw, lat: 0, lon: 0 })).toBeNull()
    expect(parseBikeStation({ ...raw, lat: 'x' })).toBeNull()
    expect(parseBikeStation(null)).toBeNull()
  })

  it('sin nombre usa el id', () => {
    expect(parseBikeStation({ ...raw, name: undefined })?.name).toBe('Estación 1')
  })
})

describe('parseBikeStations', () => {
  it('filtra las no válidas y tolera lo que no es lista', () => {
    expect(parseBikeStations([raw, { id: '2' }, null])).toHaveLength(1)
    expect(parseBikeStations(undefined)).toEqual([])
    expect(parseBikeStations({ data: [raw] })).toEqual([])
  })
})

describe('bikeLevel', () => {
  it('vacía, pocas o suficientes', () => {
    expect(bikeLevel({ bikes: 0 })).toBe('empty')
    expect(bikeLevel({ bikes: 1 })).toBe('low')
    expect(bikeLevel({ bikes: 2 })).toBe('low')
    expect(bikeLevel({ bikes: 3 })).toBe('ok')
  })
})

describe('nearestStops con estaciones', () => {
  it('ordena por distancia y conserva los campos de la estación', () => {
    const list = parseBikeStations([raw, { ...raw, id: '2', lat: 40.43 }, { ...raw, id: '3', lat: 40.42 }])
    const r = nearestStops(list, { lat: 40.4169, lon: -3.7035 }, 2)
    expect(r.map((s) => s.id)).toEqual(['1', '3'])
    expect(r[1].bikes).toBe(5)
    expect(r[0].dist).toBeLessThan(1)
  })
})
