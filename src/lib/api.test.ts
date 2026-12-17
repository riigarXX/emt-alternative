import { describe, expect, it } from 'vitest'
import { locateBus, norm, searchStops, toLineArrivals } from './api'
import type { RouteStop, Stop } from './types'

describe('norm', () => {
  it('sin acentos y en minúsculas', () => {
    expect(norm('Plaza de Castilla – Ópera ÑÜ')).toBe('plaza de castilla – opera nu')
    expect(norm(null)).toBe('')
    expect(norm(27)).toBe('27')
  })
})

describe('searchStops', () => {
  const s = (id: string, name: string): Stop => ({ id, name, lines: [] })
  const list = [s('1234', 'Atocha'), s('12', 'Puerta del Sol'), s('120', 'Plaza de Castilla'), s('5', 'Ópera'), s('312', 'Sol - Carretas')]

  it('consulta vacía: nada', () => {
    expect(searchStops(list, '')).toEqual([])
    expect(searchStops(list, '   ')).toEqual([])
  })

  it('por número: exacta primero y luego las que empiezan igual', () => {
    expect(searchStops(list, '12').map((x) => x.id)).toEqual(['12', '1234', '120'])
    expect(searchStops(list, ' 5 ').map((x) => x.id)).toEqual(['5'])
    expect(searchStops(list, '99')).toEqual([])
  })

  it('por nombre: todas las palabras, en cualquier orden, sin acentos ni mayúsculas', () => {
    expect(searchStops(list, 'sol').map((x) => x.id)).toEqual(['12', '312'])
    expect(searchStops(list, 'SOL puerta').map((x) => x.id)).toEqual(['12'])
    expect(searchStops(list, 'opera').map((x) => x.id)).toEqual(['5'])
    expect(searchStops(list, 'ÓPERA').map((x) => x.id)).toEqual(['5'])
    expect(searchStops(list, 'sol castilla')).toEqual([])
  })

  it('respeta el límite', () => {
    expect(searchStops(list, '1', 2)).toHaveLength(2)
    expect(searchStops(list, 'a', 1)).toHaveLength(1)
  })
})

describe('locateBus', () => {
  // Paradas en fila hacia el norte, ~111 m entre cada una. El usuario espera en la 4.
  const route: RouteStop[] = Array.from({ length: 6 }, (_, i) => ({ id: String(i), name: `P${i}`, pos: { lat: 40.4 + i * 0.001, lon: -3.7 } }))
  const USER = 4

  it('sin datos del bus no se sabe dónde está', () => {
    expect(locateBus(route, USER)).toBe(-1)
    expect(locateBus(route, USER, {})).toBe(-1)
  })

  it('en la primera parada del recorrido el bus aún no ha pasado ninguna', () => {
    expect(locateBus(route, 0, { dist: 300 })).toBe(-1)
  })

  it('a distancia 0 ya ha pasado la anterior', () => {
    expect(locateBus(route, USER, { dist: 0 })).toBe(USER - 1)
  })

  it('con la distancia de la EMT, recorriendo hacia atrás', () => {
    expect(locateBus(route, USER, { dist: 50 })).toBe(3)
    expect(locateBus(route, USER, { dist: 250 })).toBe(1)
    expect(locateBus(route, USER, { dist: 100_000 })).toBe(0)
  })

  // Para el GPS, paradas a ~555 m: con tramos más cortos que el margen de empate (80 m) decide la distancia.
  const wide: RouteStop[] = Array.from({ length: 6 }, (_, i) => ({ id: String(i), name: `P${i}`, pos: { lat: 40.4 + i * 0.005, lon: -3.7 } }))

  it('con GPS, el tramo donde cae el bus aunque la distancia no cuadre', () => {
    expect(locateBus(wide, USER, { pos: { lat: 40.4075, lon: -3.7 }, dist: 50 })).toBe(1)
    expect(locateBus(wide, USER, { pos: { lat: 40.4172, lon: -3.7005 } })).toBe(3)
  })

  it('GPS lejos del recorrido: se usa la distancia', () => {
    expect(locateBus(wide, USER, { pos: { lat: 40.4075, lon: -3.65 }, dist: 50 })).toBe(3)
  })

  it('tramos casi igual de cerca del GPS: decide la distancia de la EMT', () => {
    expect(locateBus(route, USER, { pos: { lat: 40.4015, lon: -3.7 }, dist: 50 })).toBe(2)
    expect(locateBus(route, USER, { pos: { lat: 40.4015, lon: -3.7 }, dist: 300 })).toBe(1)
  })

  it('sin coordenadas en la parada del usuario se ignora el GPS', () => {
    const sinPos = route.map((r, i) => (i === USER ? { ...r, pos: null } : r))
    expect(locateBus(sinPos, USER, { pos: { lat: 40.4015, lon: -3.7 } })).toBe(-1)
  })
})

describe('toLineArrivals', () => {
  // elemento real de /arrives/ (parada 5506)
  const real = {
    line: '25', stop: '5506', isHead: 'False', destination: 'PLAZA ESPAÑA', deviation: 0, bus: 213,
    geometry: { type: 'Point', coordinates: [-3.7608872346662645, 40.38508258606966] },
    estimateArrive: 1325, DistanceBus: 372, positionTypeBus: '3',
  }

  it('conserva positionTypeBus e isHead', () => {
    const [a] = toLineArrivals({ data: [{ Arrive: [real] }] })['25']
    expect(a).toMatchObject({ eta: 1325, dist: 372, bus: 213, dest: 'PLAZA ESPAÑA', posType: '3', isHead: false })
    expect(a.pos?.lat).toBeCloseTo(40.38508, 5)
  })

  it('sin esos campos no los inventa', () => {
    const [a] = toLineArrivals({ data: [{ Arrive: [{ line: '25', estimateArrive: 60, DistanceBus: 200 }] }] })['25']
    expect(a.posType).toBeUndefined()
    expect(a.isHead).toBeUndefined()
  })
})
