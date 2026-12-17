import { describe, expect, it } from 'vitest'
import { MAX_EXTRAPOLATE_MS, NO_ETA, countdownCue, isFar, liveEta, nearestStops, stopsInBounds } from './logic'
import type { Stop, StopWithDist } from './types'

// ~111 m por milésima de grado de latitud: paradas en fila hacia el norte desde Sol.
const stop = (id: string, lat?: number, lon?: number): Stop => ({ id, name: `Parada ${id}`, lines: [], lat, lon })

describe('liveEta', () => {
  it('deja intactos los valores sin estimación', () => {
    expect(liveEta(NO_ETA, 0, 10000)).toBe(NO_ETA)
    expect(liveEta(NO_ETA + 5, 0, 10000)).toBe(NO_ETA + 5)
    expect(liveEta(NaN, 0, 10000)).toBeNaN()
    expect(liveEta(Infinity, 0, 10000)).toBe(Infinity)
  })

  it('descuenta el tiempo pasado desde que llegó el dato', () => {
    expect(liveEta(120, 1000, 31000)).toBe(90)
    expect(liveEta(120, 1000, 1000)).toBe(120)
  })

  it('redondea a segundos enteros', () => {
    expect(liveEta(100, 0, 1400)).toBe(99)
    expect(liveEta(100, 0, 1600)).toBe(98)
  })

  it('congela la cuenta atrás pasado MAX_EXTRAPOLATE_MS', () => {
    const tope = 300 - MAX_EXTRAPOLATE_MS / 1000
    expect(liveEta(300, 0, MAX_EXTRAPOLATE_MS)).toBe(tope)
    expect(liveEta(300, 0, MAX_EXTRAPOLATE_MS * 10)).toBe(tope)
  })

  it('nunca devuelve negativo', () => {
    expect(liveEta(10, 0, 50000)).toBe(0)
  })

  it('con el reloj hacia atrás o un instante inválido no descuenta nada', () => {
    expect(liveEta(120, 50000, 1000)).toBe(120)
    expect(liveEta(120, NaN, 1000)).toBe(120)
  })
})

describe('nearestStops', () => {
  const pos = { lat: 40.4, lon: -3.7 }
  const list = [stop('lejos', 40.405, -3.7), stop('sin-coords'), stop('cerca', 40.401, -3.7), stop('media', 40.403, -3.7)]

  it('ordena por distancia y descarta las paradas sin coordenadas', () => {
    const r = nearestStops(list, pos)
    expect(r.map((s) => s.id)).toEqual(['cerca', 'media', 'lejos'])
    expect(r[0].dist).toBeGreaterThan(100)
    expect(r[0].dist).toBeLessThan(120)
  })

  it('respeta el límite', () => {
    expect(nearestStops(list, pos, 2).map((s) => s.id)).toEqual(['cerca', 'media'])
  })

  it('no modifica la lista original', () => {
    nearestStops(list, pos)
    expect(list[0]).not.toHaveProperty('dist')
  })
})

describe('isFar', () => {
  const withDist = (dist: number): StopWithDist => ({ id: '1', name: '', lines: [], lat: 0, lon: 0, dist })

  it('sin paradas no se considera lejos', () => {
    expect(isFar([])).toBe(false)
  })

  it('lejos solo si la más cercana pasa de 5 km', () => {
    expect(isFar([withDist(4999)])).toBe(false)
    expect(isFar([withDist(5000)])).toBe(false)
    expect(isFar([withDist(5001)])).toBe(true)
  })
})

describe('stopsInBounds', () => {
  const bounds = { south: 40.4, west: -3.71, north: 40.41, east: -3.69 }
  const center = { lat: 40.405, lon: -3.7 }
  const list = [
    stop('borde-sur', 40.4, -3.7),
    stop('centro', 40.405, -3.7),
    stop('fuera', 40.42, -3.7),
    stop('sin-coords'),
    stop('casi-centro', 40.406, -3.7),
    stop('borde-este', 40.405, -3.69),
  ]

  it('devuelve las de dentro (bordes incluidos) en su orden si caben', () => {
    const r = stopsInBounds(list, bounds, center, 10)
    expect(r.total).toBe(4)
    expect(r.stops.map((s) => s.id)).toEqual(['borde-sur', 'centro', 'casi-centro', 'borde-este'])
  })

  it('si superan el límite se quedan las más centradas', () => {
    const r = stopsInBounds(list, bounds, center, 2)
    expect(r.total).toBe(4)
    expect(r.stops.map((s) => s.id)).toEqual(['centro', 'casi-centro'])
  })

  it('con el límite justo no recorta', () => {
    expect(stopsInBounds(list, bounds, center, 4).stops).toHaveLength(4)
  })
})

describe('countdownCue', () => {
  it('sin lectura anterior no avisa (lo ya pasado al abrir no se repite)', () => {
    expect(countdownCue(undefined, 40)).toBeNull()
    expect(countdownCue(undefined, 10)).toBeNull()
    expect(countdownCue(NaN, 10)).toBeNull()
    expect(countdownCue(NO_ETA, 10)).toBeNull()
  })

  it('avisa al bajar de 1 minuto', () => {
    expect(countdownCue(60, 59)).toBe('minute')
    expect(countdownCue(75, 45)).toBe('minute')
  })

  it('avisa al pasar a "Ahora", también si se salta el minuto', () => {
    expect(countdownCue(31, 30)).toBe('now')
    expect(countdownCue(90, 20)).toBe('now')
  })

  it('no avisa en los demás ticks', () => {
    expect(countdownCue(59, 58)).toBeNull()
    expect(countdownCue(30, 29)).toBeNull()
    expect(countdownCue(120, 119)).toBeNull()
    expect(countdownCue(40, 70)).toBeNull()
    expect(countdownCue(40, NaN)).toBeNull()
  })
})
