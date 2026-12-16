import { describe, expect, it } from 'vitest'
import { bearing, busHeading, chooseBusFix, followBus, GPS_AGREE_M, liveRest, placeBus, routePoint } from './busPosition'
import { haversine } from './geo'
import { MAX_EXTRAPOLATE_MS, NO_ETA } from './logic'
import type { Arrival, LatLon, RouteStop } from './types'

// Paradas en fila hacia el norte, una milésima de grado (~111 m) entre cada una. El usuario espera en la 4.
const LON = -3.7
const at = (i: number): LatLon => ({ lat: 40.4 + i * 0.001, lon: LON })
const route: RouteStop[] = Array.from({ length: 6 }, (_, i) => ({ id: String(i), name: `P${i}`, pos: at(i) }))
const USER = 4
const SEG = haversine(at(0), at(1))

// latitud del punto a `m` metros por detrás de la parada del usuario
const latBefore = (m: number) => at(USER).lat - (m / SEG) * 0.001

describe('routePoint', () => {
  it('a distancia 0, en la parada del usuario', () => {
    const p = routePoint(route, USER, 0)
    expect(p?.pos).toEqual(at(USER))
    expect(p?.idx).toBe(USER - 1)
  })

  it('interpola dentro del tramo', () => {
    const half = routePoint(route, USER, SEG / 2)
    expect(half?.idx).toBe(3)
    expect(half?.pos.lat).toBeCloseTo(40.4035, 6)
    expect(half?.pos.lon).toBeCloseTo(LON, 6)
    const p = routePoint(route, USER, SEG * 1.5)
    expect(p?.idx).toBe(2)
    expect(p?.pos.lat).toBeCloseTo(40.4025, 6)
  })

  it('más allá del inicio del recorrido se queda en la primera parada', () => {
    expect(routePoint(route, USER, 100_000)).toEqual({ pos: at(0), idx: 0 })
  })

  it('salta las paradas sin coordenadas', () => {
    const hueco = route.map((s, i) => (i === 3 ? { ...s, pos: null } : s))
    const p = routePoint(hueco, USER, SEG * 1.5)
    expect(p?.idx).toBe(2)
    expect(p?.pos.lat).toBeCloseTo(40.4025, 6)
  })

  it('sin distancia válida, en la cabecera o sin coordenadas de la parada: nada', () => {
    expect(routePoint(route, USER, NaN)).toBeNull()
    expect(routePoint(route, USER, -5)).toBeNull()
    expect(routePoint(route, 0, 100)).toBeNull()
    expect(routePoint(route.map((s, i) => (i === USER ? { ...s, pos: null } : s)), USER, 100)).toBeNull()
  })
})

describe('chooseBusFix', () => {
  it('GPS que cuadra con la distancia: el GPS', () => {
    const gps = { lat: 40.4022, lon: LON }
    const fix = chooseBusFix(route, USER, SEG * 1.5, gps)
    expect(fix).toMatchObject({ source: 'gps', pos: gps, idx: 2 })
    expect(fix?.rest).toBeCloseTo(SEG * 1.8, 0)
  })

  it('GPS retrasado (bus a 1 min pintado a 4): el punto de la distancia', () => {
    const fix = chooseBusFix(route, USER, 60, { lat: 40.4005, lon: LON })
    expect(fix).toMatchObject({ source: 'distance', idx: 3, rest: 60 })
    expect(fix?.pos.lat).toBeCloseTo(latBefore(60), 6)
  })

  it('el margen GPS_AGREE_M decide cuándo el GPS va retrasado', () => {
    const dist = 60
    const justo = { lat: latBefore(dist + GPS_AGREE_M - 10), lon: LON }
    const lejos = { lat: latBefore(dist + GPS_AGREE_M + 10), lon: LON }
    expect(chooseBusFix(route, USER, dist, justo)?.source).toBe('gps')
    expect(chooseBusFix(route, USER, dist, lejos)?.source).toBe('distance')
  })

  it('GPS adelantado respecto a la distancia: el GPS, que es lo más reciente', () => {
    const gps = { lat: 40.4038, lon: LON }
    expect(chooseBusFix(route, USER, 400, gps)).toMatchObject({ source: 'gps', pos: gps, idx: 3 })
  })

  it('sin GPS: el punto de la distancia', () => {
    const fix = chooseBusFix(route, USER, SEG / 2, null)
    expect(fix).toMatchObject({ source: 'distance', idx: 3 })
    expect(fix?.pos.lat).toBeCloseTo(40.4035, 6)
  })

  it('sin distancia: el GPS si cae en el recorrido; sin nada, ninguna posición', () => {
    const gps = { lat: 40.4022, lon: LON }
    expect(chooseBusFix(route, USER, NaN, gps)).toMatchObject({ source: 'gps', pos: gps, idx: 2 })
    expect(chooseBusFix(route, USER, NaN, null)).toBeNull()
  })

  it('GPS fuera del recorrido (desvío): se usa si no está más lejos de lo que dice la distancia', () => {
    const desvio = { lat: 40.4022, lon: -3.69 } // ~850 m al este
    expect(chooseBusFix(route, USER, 60, desvio)?.source).toBe('distance')
    expect(chooseBusFix(route, USER, 1000, desvio)).toMatchObject({ source: 'gps', pos: desvio, idx: 0 })
    expect(chooseBusFix(route, USER, NaN, desvio)).toMatchObject({ source: 'gps', idx: -1 })
  })

  it('sin coordenadas en la parada del usuario: la parada aproximada', () => {
    const sinPos = route.map((s, i) => (i === USER ? { ...s, pos: null } : s))
    expect(chooseBusFix(sinPos, USER, 50, null)).toMatchObject({ source: 'stop', idx: 3, pos: at(3) })
  })
})

describe('liveRest', () => {
  it('descuenta al ritmo de la cuenta atrás', () => {
    expect(liveRest(300, 60, 0, 30000)).toBe(150)
    expect(liveRest(300, 60, 0, 0)).toBe(300)
    expect(liveRest(300, 60, 0, 90000)).toBe(0)
  })

  it('respeta el tope MAX_EXTRAPOLATE_MS de liveEta', () => {
    const tope = 120 - MAX_EXTRAPOLATE_MS / 1000
    expect(liveRest(300, 120, 0, MAX_EXTRAPOLATE_MS * 10)).toBeCloseTo((300 * tope) / 120, 6)
  })

  it('sin tiempo válido o sin distancia no se mueve', () => {
    expect(liveRest(300, 0, 0, 30000)).toBe(300)
    expect(liveRest(300, NO_ETA, 0, 30000)).toBe(300)
    expect(liveRest(300, NaN, 0, 30000)).toBe(300)
    expect(liveRest(NaN, 60, 0, 30000)).toBeNaN()
  })

  it('nunca retrocede', () => {
    expect(liveRest(300, 60, 30000, 0)).toBe(300)
  })
})

describe('placeBus', () => {
  it('sin tiempo transcurrido es lo mismo que chooseBusFix', () => {
    const gps = { lat: 40.4022, lon: LON }
    expect(placeBus(route, USER, { dist: 60, eta: 60, gps, t: 0 }, 0)).toEqual(chooseBusFix(route, USER, 60, gps))
  })

  it('el punto de la distancia avanza con la cuenta atrás y cambia de tramo', () => {
    const fix = placeBus(route, USER, { dist: SEG * 1.5, eta: 120, gps: null, t: 0 }, 60000)
    expect(fix?.source).toBe('distance')
    expect(fix?.rest).toBeCloseTo(SEG * 0.75, 6)
    expect(fix?.idx).toBe(3)
    expect(fix?.pos.lat).toBeCloseTo(40.40325, 6)
  })

  it('el GPS se desplaza lo que avanza su proyección, sin saltar a la línea entre paradas', () => {
    const gps = { lat: 40.4022, lon: -3.6999 }
    const fix = placeBus(route, USER, { dist: SEG * 1.5, eta: 120, gps, t: 0 }, 60000)
    expect(fix?.source).toBe('gps')
    expect(fix?.pos.lon).toBeCloseTo(-3.6999, 6)
    expect(fix?.pos.lat).toBeCloseTo(40.4031, 4)
    expect(fix?.idx).toBe(3)
  })

  it('no pasa de la parada del usuario', () => {
    const fix = placeBus(route, USER, { dist: 100, eta: 30, gps: null, t: 0 }, MAX_EXTRAPOLATE_MS)
    expect(fix?.rest).toBe(0)
    expect(fix?.pos.lat).toBeCloseTo(at(USER).lat, 6)
  })

  it('sin estimación de tiempo se queda donde está', () => {
    const fix = placeBus(route, USER, { dist: SEG / 2, eta: NO_ETA, gps: null, t: 0 }, 30000)
    expect(fix).toEqual(chooseBusFix(route, USER, SEG / 2, null))
  })
})

describe('followBus', () => {
  const arr = (eta: number, bus?: number): Arrival => ({ eta, dist: eta * 5, bus, dest: '', pos: null })

  it('con identificador, el mismo vehículo', () => {
    expect(followBus([arr(60, 1), arr(300, 2)], arr(320, 2), 0, 20000)).toEqual(arr(300, 2))
    expect(followBus([arr(60, 1)], arr(320, 2), 0, 20000)).toBeNull()
  })

  it('sin identificador, el que llega cuando se esperaba (no el primero de la lista)', () => {
    expect(followBus([arr(60), arr(600)], arr(620), 0, 20000)).toEqual(arr(600))
    expect(followBus([arr(60), arr(600)], arr(80), 0, 20000)).toEqual(arr(60))
  })

  it('sin identificador y nada parecido: ya no figura', () => {
    expect(followBus([arr(700)], arr(60), 0, 300000)).toBeNull()
    expect(followBus([], arr(60), 0, 10000)).toBeNull()
    expect(followBus(undefined, arr(60), 0, 10000)).toBeNull()
  })
})

describe('bearing', () => {
  const o: LatLon = { lat: 40.4, lon: -3.7 }
  it('los cuatro puntos cardinales', () => {
    expect(bearing(o, { lat: 40.401, lon: -3.7 })).toBeCloseTo(0, 6)
    expect(bearing(o, { lat: 40.4, lon: -3.699 })).toBeCloseTo(90, 6)
    expect(bearing(o, { lat: 40.399, lon: -3.7 })).toBeCloseTo(180, 6)
    expect(bearing(o, { lat: 40.4, lon: -3.701 })).toBeCloseTo(270, 6)
  })

  it('corrige la longitud por la latitud: la diagonal en metros da 45°', () => {
    const dLon = 0.001 / Math.cos((40.4005 * Math.PI) / 180)
    expect(bearing(o, { lat: 40.401, lon: -3.7 + dLon })).toBeCloseTo(45, 1)
  })

  it('el mismo punto no da rumbo', () => {
    expect(bearing(o, { ...o })).toBeNull()
  })
})

describe('busHeading', () => {
  // en L: hacia el norte hasta la parada 2 y después hacia el este
  const ele: RouteStop[] = [
    { id: '0', name: 'P0', pos: { lat: 40.4, lon: LON } },
    { id: '1', name: 'P1', pos: { lat: 40.401, lon: LON } },
    { id: '2', name: 'P2', pos: { lat: 40.402, lon: LON } },
    { id: '3', name: 'P3', pos: { lat: 40.402, lon: LON + 0.001 } },
    { id: '4', name: 'P4', pos: { lat: 40.402, lon: LON + 0.002 } },
  ]

  it('a mitad de tramo mira a la siguiente parada', () => {
    expect(busHeading(ele, 4, { pos: { lat: 40.4005, lon: LON }, idx: 0 })).toBeCloseTo(0, 6)
    expect(busHeading(ele, 4, { pos: { lat: 40.402, lon: LON + 0.0005 }, idx: 2 })).toBeCloseTo(90, 6)
  })

  it('sobre una parada usa el tramo siguiente', () => {
    // sobre la parada que acaba de pasar (posición aproximada)
    expect(busHeading(ele, 4, { pos: ele[2].pos!, idx: 2 })).toBeCloseTo(90, 6)
    // al final del tramo, ya en la parada siguiente: el tramo que sale de ella
    expect(busHeading(ele, 4, { pos: ele[2].pos!, idx: 1 })).toBeCloseTo(90, 6)
  })

  it('hacia el sur y el oeste en un recorrido de vuelta', () => {
    const vuelta = [...ele].reverse()
    expect(busHeading(vuelta, 4, { pos: { lat: 40.402, lon: LON + 0.0015 }, idx: 0 })).toBeCloseTo(270, 6)
    expect(busHeading(vuelta, 4, { pos: { lat: 40.4015, lon: LON }, idx: 2 })).toBeCloseTo(180, 6)
  })

  it('salta los tramos de longitud cero y las paradas sin coordenadas', () => {
    const raro: RouteStop[] = [ele[0], ele[1], { ...ele[1], id: '1b' }, { id: 'x', name: 'X', pos: null }, ele[3]]
    expect(busHeading(raro, 4, { pos: ele[1].pos!, idx: 1 })).toBeCloseTo(bearing(ele[1].pos!, ele[3].pos!)!, 6)
  })

  it('sin tramo conocido mira a la parada del usuario', () => {
    expect(busHeading(ele, 2, { pos: { lat: 40.4, lon: LON + 0.0001 }, idx: -1 })).toBeCloseTo(bearing({ lat: 40.4, lon: LON + 0.0001 }, ele[2].pos!)!, 6)
  })

  it('sin geometría usa el último desplazamiento, y si tampoco lo hay devuelve null', () => {
    const solo: RouteStop[] = [ele[0], { id: 'y', name: 'Y', pos: null }]
    const at = { pos: ele[0].pos!, idx: 0 }
    expect(busHeading(solo, 1, at, { lat: 40.4, lon: LON + 0.001 })).toBeCloseTo(270, 6)
    expect(busHeading(solo, 1, at)).toBeNull()
    expect(busHeading(solo, 1, at, ele[0].pos)).toBeNull()
    expect(busHeading([], 0, { pos: ele[0].pos!, idx: -1 })).toBeNull()
  })
})
