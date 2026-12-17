import { describe, expect, it } from 'vitest'
import {
  bearing, busHeading, chooseBusFix, followBus, GPS_AGREE_M, implausibleFix, liveRest, MIN_BUS_SPEED_MS, MIN_SPEED_CHECK_ETA_S, placeBus,
  positionReliable, routePoint, shownDist,
} from './busPosition'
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

describe('implausibleFix / positionReliable', () => {
  // respuesta real de /arrives/ en la parada 5506
  const real: Pick<Arrival, 'dist' | 'eta' | 'posType'>[] = [
    { eta: 21, dist: 64, posType: '0' },
    { eta: 314, dist: 1119, posType: '0' },
    { eta: 1009, dist: 3077, posType: '0' },
  ]

  it('buses reales con posición normal y velocidad coherente: fiables', () => {
    for (const b of real) expect(positionReliable(b)).toBe(true)
  })

  it('bus real a 372 m y 22 min con positionTypeBus 3: no fiable', () => {
    expect(positionReliable({ eta: 1325, dist: 372, posType: '3' })).toBe(false)
  })

  it('un tipo de posición distinto de "0" basta, aunque la velocidad cuadre', () => {
    expect(implausibleFix(1119, 314, '3')).toBe(true)
  })

  it('sin positionTypeBus decide la velocidad', () => {
    expect(implausibleFix(1119, 314)).toBe(false)
    expect(implausibleFix(372, 1325)).toBe(true)
  })

  it('atasco (600 m en 6 min, 1,7 m/s): fiable', () => {
    expect(implausibleFix(600, 360, '0')).toBe(false)
  })

  it('llegadas cercanas: distancia y tiempo pequeños son coherentes', () => {
    expect(implausibleFix(0, 0, '0')).toBe(false)
    expect(implausibleFix(64, 0, '0')).toBe(false)
    expect(implausibleFix(100, 180, '0')).toBe(false)
    expect(implausibleFix(0, MIN_SPEED_CHECK_ETA_S, '0')).toBe(false)
  })

  it('distancia 0 con la llegada lejana: no fiable', () => {
    expect(implausibleFix(0, 600, '0')).toBe(true)
  })

  it('justo en el umbral de velocidad sigue siendo fiable', () => {
    expect(implausibleFix(MIN_BUS_SPEED_MS * 600, 600)).toBe(false)
    expect(implausibleFix(MIN_BUS_SPEED_MS * 600 - 1, 600)).toBe(true)
  })

  it('sin tiempo o distancia válidos no se juzga la velocidad', () => {
    expect(implausibleFix(NaN, 900)).toBe(false)
    expect(implausibleFix(100, NaN)).toBe(false)
    expect(implausibleFix(100, NO_ETA)).toBe(false)
  })
})

describe('placeBus con la posición en duda', () => {
  const reading = { dist: 50, eta: 1325, t: 0, reliable: false }

  it('no usa la distancia: sin GPS no se pinta', () => {
    expect(placeBus(route, USER, { ...reading, gps: null }, 0)).toBeNull()
  })

  it('GPS cerca del recorrido: en su GPS y sin avanzar con la cuenta atrás', () => {
    const gps = { lat: at(0).lat + 0.0002, lon: LON }
    const fix = placeBus(route, USER, { ...reading, gps }, MAX_EXTRAPOLATE_MS)
    expect(fix).toEqual({ pos: gps, idx: 0, source: 'gps', rest: NaN })
  })

  it('GPS lejos del recorrido: no se pinta', () => {
    expect(placeBus(route, USER, { ...reading, gps: { lat: at(0).lat, lon: LON + 0.02 } }, 0)).toBeNull()
  })

  it('fiable por defecto: se sitúa con la distancia como siempre', () => {
    expect(placeBus(route, USER, { dist: 50, eta: 60, gps: null, t: 0 }, 0)?.source).toBe('distance')
  })
})

describe('shownDist', () => {
  it('la distancia solo se enseña si la posición es fiable', () => {
    expect(shownDist({ eta: 314, dist: 1119, posType: '0' })).toBe(1119)
    expect(shownDist({ eta: 1325, dist: 372, posType: '3' })).toBeNaN()
  })
})
