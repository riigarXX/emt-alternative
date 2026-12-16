import { describe, expect, it } from 'vitest'
import { MAX_LINE_RESULTS, allLines, nearestRouteStop, searchLines } from './lines'
import type { RouteStop } from './types'

describe('allLines', () => {
  it('junta las líneas sin repetir y en orden natural', () => {
    const stops = [{ lines: ['10', '2', 'N2'] }, { lines: ['2', 'C1', '1', '100'] }, { lines: [] }]
    expect(allLines(stops)).toEqual(['1', '2', '10', '100', 'C1', 'N2'])
  })

  it('sin paradas, vacío', () => {
    expect(allLines([])).toEqual([])
  })
})

describe('searchLines', () => {
  const lines = ['1', '2', '10', '100', '101', '12', 'N1', 'N2', 'N26', 'C1', 'SE712']

  it('consulta vacía o solo espacios no devuelve nada', () => {
    expect(searchLines(lines, '')).toEqual([])
    expect(searchLines(lines, '   ')).toEqual([])
  })

  it('primero la exacta y luego las que empiezan igual, en el orden recibido', () => {
    expect(searchLines(lines, '1')).toEqual(['1', '10', '100', '101', '12'])
    expect(searchLines(lines, '10')).toEqual(['10', '100', '101'])
  })

  it('sin distinguir mayúsculas ni espacios', () => {
    expect(searchLines(lines, 'n 2')).toEqual(['N2', 'N26'])
    expect(searchLines(lines, 'se712')).toEqual(['SE712'])
    expect(searchLines(lines, ' c1 ')).toEqual(['C1'])
  })

  it('no busca en medio de la etiqueta', () => {
    expect(searchLines(lines, '26')).toEqual([])
  })

  it('respeta el límite', () => {
    const muchas = Array.from({ length: 20 }, (_, i) => `1${i}`)
    expect(searchLines(muchas, '1')).toHaveLength(MAX_LINE_RESULTS)
    expect(searchLines(lines, '1', 2)).toEqual(['1', '10'])
  })
})

describe('nearestRouteStop', () => {
  const r = (id: string, lat?: number): RouteStop => ({ id, name: id, pos: lat === undefined ? null : { lat, lon: -3.7 } })

  it('índice y distancia de la parada más cercana', () => {
    const stops = [r('a', 40.4), r('b'), r('c', 40.402), r('d', 40.404)]
    const { idx, dist } = nearestRouteStop(stops, { lat: 40.4025, lon: -3.7 })
    expect(idx).toBe(2)
    expect(dist).toBeGreaterThan(50)
    expect(dist).toBeLessThan(60)
  })

  it('-1 si ninguna tiene coordenadas', () => {
    expect(nearestRouteStop([r('a'), r('b')], { lat: 40, lon: -3 })).toEqual({ idx: -1, dist: Infinity })
    expect(nearestRouteStop([], { lat: 40, lon: -3 })).toEqual({ idx: -1, dist: Infinity })
  })
})
