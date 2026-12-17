import { describe, expect, it, vi } from 'vitest'
import {
  candidateLines,
  ESTIMATED_WAIT_MIN,
  MAX_LINES,
  mapLimit,
  planTrip,
  stopsNear,
  waitFrom,
  type BusStep,
  type Itinerary,
  type PlanDeps,
  type PlanPhase,
  type PlanPlace,
  type PlanResult,
} from './planner'
import type { LineArrivals, RouteStop, Stop } from './types'

// Red inventada al norte de un punto de Madrid. ~111 m por milésima de latitud y ~85 m por milésima de longitud.
const stop = (id: string, lat: number | undefined, lon: number | undefined, lines: string[]): Stop => ({ id, name: `Parada ${id}`, lines, lat, lon })
const rs = (s: Stop, withPos = true): RouteStop => ({
  id: s.id,
  name: s.name,
  pos: withPos && s.lat !== undefined && s.lon !== undefined ? { lat: s.lat, lon: s.lon } : null,
})
const place = (label: string, lat: number, lon: number): PlanPlace => ({ label, lat, lon })

const O = place('Origen', 40.4, -3.7)
const D = place('Destino', 40.43, -3.7)

// Línea 1: recta hacia el norte de O a D. Línea 6: llega también, pero dando un rodeo enorme por el este.
const L1 = [40.401, 40.405, 40.41, 40.415, 40.42, 40.425, 40.429].map((lat, i) => stop(`10${i + 1}`, lat, -3.7, ['1']))
const L6 = [stop('601', 40.4005, -3.7005, ['6']), stop('602', 40.4, -3.65, ['6']), stop('603', 40.43, -3.65, ['6']), stop('604', 40.4295, -3.7005, ['6'])]
const FAR = [stop('901', 40.45, -3.7, ['9']), stop('902', 40.46, -3.7, ['9'])]

type Routes = Record<string, RouteStop[]>

function deps(stops: Stop[], routes: Routes, arrivals: Record<string, LineArrivals> = {}, extra: Partial<PlanDeps> = {}) {
  const lineStops = vi.fn(async (line: string, dir: 1 | 2) => {
    const r = routes[`${line}/${dir}`]
    if (!r) throw new Error(`Sin sentido ${dir} en la línea ${line}`)
    return r
  })
  const arr = vi.fn(async (id: string) => arrivals[id] ?? {})
  return { stops, now: 1_000_000, ...extra, lineStops, arrivals: arr }
}

const ok = (r: PlanResult): Itinerary[] => {
  if (r.kind !== 'ok') throw new Error(`Se esperaban rutas y llegó ${JSON.stringify(r)}`)
  return r.itineraries
}
const buses = (it: Itinerary) => it.steps.filter((s): s is BusStep => s.type === 'bus')
const lines = (it: Itinerary) => buses(it).map((b) => b.line).join('>')
const arrival = (eta: number) => ({ eta, dist: 500, dest: 'X', pos: null })

const baseRoutes: Routes = {
  '1/1': L1.map((s) => rs(s)),
  '1/2': [...L1].reverse().map((s) => rs(s)),
  '6/1': L6.map((s) => rs(s)),
  '9/1': FAR.map((s) => rs(s)),
}

describe('utilidades', () => {
  it('stopsNear: dentro del radio, ordenadas y sin las que no tienen coordenadas', () => {
    const near = stopsNear([...L1, stop('x', undefined, undefined, ['1'])], O, 600)
    expect(near.map((n) => n.stop.id)).toEqual(['101', '102'])
    expect(near[0].dist).toBeCloseTo(111, -1)
  })

  it('candidateLines: primero las de los dos extremos, y con tope', () => {
    const near = (ls: string[], d = 100) => ({ stop: { ...stop('s', 0, 0, ls), lat: 0, lon: 0 }, dist: d })
    expect(candidateLines([near(['a', 'b']), near(['c'], 300)], [near(['x', 'b'])])).toEqual(['b', 'a', 'x', 'c'])
    const many = Array.from({ length: 40 }, (_, i) => `L${i}`)
    const out = candidateLines([near(many)], [near(['L39'])])
    expect(out).toHaveLength(MAX_LINES)
    expect(out[0]).toBe('L39')
  })

  it('mapLimit respeta la concurrencia y el orden', async () => {
    let running = 0
    let peak = 0
    const out = await mapLimit([1, 2, 3, 4, 5, 6, 7], 3, async (x) => {
      peak = Math.max(peak, ++running)
      await new Promise((r) => setTimeout(r, 1))
      running--
      return x * 2
    })
    expect(out).toEqual([2, 4, 6, 8, 10, 12, 14])
    expect(peak).toBe(3)
  })

  it('waitFrom: primer bus al que da tiempo a llegar; sin dato, estimación', () => {
    const arr: LineArrivals = { '1': [arrival(60), arrival(600)] }
    expect(waitFrom(arr, '1', 2)).toEqual({ waitMin: 8, live: true })
    expect(waitFrom(arr, '1', 0.5)).toEqual({ waitMin: 0.5, live: true })
    expect(waitFrom(arr, '1', 11)).toEqual({ waitMin: ESTIMATED_WAIT_MIN, live: false })
    expect(waitFrom({ '1': [arrival(999999)] }, '1', 0)).toEqual({ waitMin: ESTIMATED_WAIT_MIN, live: false })
    expect(waitFrom(null, '1', 0)).toEqual({ waitMin: ESTIMATED_WAIT_MIN, live: false })
  })
})

describe('planTrip: directas', () => {
  it('encuentra la directa, en el sentido correcto, y la ordena por delante del rodeo', async () => {
    const d = deps([...L1, ...L6, ...FAR], baseRoutes)
    const its = ok(await planTrip(O, D, d))
    expect(lines(its[0])).toBe('1')
    const [walk1, bus, walk2] = its[0].steps
    expect(walk1).toMatchObject({ type: 'walk', from: O, to: { stopId: '101' } })
    expect(bus).toMatchObject({ type: 'bus', line: '1', dir: 1, destino: 'Parada 107', nStops: 6, live: false, waitMin: ESTIMATED_WAIT_MIN })
    expect((bus as BusStep).stopFrom).toMatchObject({ id: '101', lines: ['1'], lat: 40.401 })
    expect((bus as BusStep).stopTo.id).toBe('107')
    expect((bus as BusStep).path).toHaveLength(7)
    expect(walk2).toMatchObject({ type: 'walk', to: D })
    expect(its[0].transfers).toBe(0)
    expect(its[0].walkM).toBe((walk1 as { dist: number }).dist + (walk2 as { dist: number }).dist)
    expect(its[0].arrival).toBe(1_000_000 + its[0].totalMin * 60000)
    // ride ≈ 3108 m × 1.2 / 216.7 m/min + 5 × 20 s ≈ 18.9; andar ≈ 2 × 1.8; espera 8
    expect(its[0].totalMin).toBeGreaterThanOrEqual(29)
    expect(its[0].totalMin).toBeLessThanOrEqual(32)
    // el sentido 2 de la línea 1 recorre las paradas al revés: nunca sale
    expect(its.flatMap(buses).some((b) => b.line === '1' && b.dir === 2)).toBe(false)
    expect(its.map(lines)).toContain('6')
    expect(its.findIndex((i) => lines(i) === '6')).toBeGreaterThan(0)
  })

  it('solo pide recorridos de las líneas cercanas, y las llegadas de las paradas de subida', async () => {
    const d = deps([...L1, ...L6, ...FAR], baseRoutes)
    await planTrip(O, D, d)
    const asked = new Set(d.lineStops.mock.calls.map(([l]) => l))
    expect([...asked].sort()).toEqual(['1', '6'])
    expect(d.arrivals.mock.calls.map(([id]) => id).sort()).toEqual(['101', '601'])
  })

  it('subida antes que bajada: un recorrido que pasa primero por el destino no vale', async () => {
    const R = [stop('r1', 40.429, -3.7, ['R']), stop('r2', 40.415, -3.7, ['R']), stop('r3', 40.401, -3.7, ['R'])]
    const r = await planTrip(O, D, deps(R, { 'R/1': R.map((s) => rs(s)) }))
    expect(r).toEqual({ kind: 'none', reason: 'routes' })
  })

  it('usa las llegadas en vivo: el primer bus al que da tiempo a llegar andando', async () => {
    const d = deps(L1, baseRoutes, { '101': { '1': [arrival(30), arrival(420)] } })
    const [it] = ok(await planTrip(O, D, d))
    const bus = buses(it)[0]
    const walk = it.steps[0] as { min: number }
    expect(bus.live).toBe(true)
    expect(bus.waitMin).toBeCloseTo(7 - walk.min, 5)
    expect(it.live).toBe(true)
  })

  it('ordena con las esperas reales: una espera larga baja la opción', async () => {
    // la directa por la 1 llega en 40 min; la 6 (más lenta) pasa ya
    const d = deps([...L1, ...L6], baseRoutes, { '101': { '1': [arrival(2400)] }, '601': { '6': [arrival(150)] } })
    const its = ok(await planTrip(O, D, d))
    const one = its.find((i) => lines(i) === '1')!
    const six = its.find((i) => lines(i) === '6')!
    expect(its.indexOf(one) < its.indexOf(six)).toBe(one.totalMin < six.totalMin)
  })

  it('línea circular: sube en la primera aparición y no da la vuelta entera', async () => {
    const C = [stop('c1', 40.401, -3.7, ['C']), stop('c2', 40.41, -3.7, ['C']), stop('c3', 40.429, -3.7, ['C']), stop('c4', 40.42, -3.69, ['C']), stop('c5', 40.405, -3.69, ['C'])]
    const route = [...C, C[0]].map((s) => rs(s))
    const [it] = ok(await planTrip(O, D, deps(C, { 'C/1': route })))
    expect(buses(it)[0]).toMatchObject({ line: 'C', nStops: 2, stopFrom: { id: 'c1' }, stopTo: { id: 'c3' } })
  })

  it('paradas sin coordenadas: se usan las del listado o se saltan', async () => {
    const route = L1.map((s, i) => (i === 0 ? rs(s, false) : i === 3 ? { id: 'ghost', name: 'Sin datos', pos: null } : rs(s)))
    const [it] = ok(await planTrip(O, D, deps(L1, { '1/1': route })))
    const bus = buses(it)[0]
    expect(bus.stopFrom).toMatchObject({ id: '101', lat: 40.401 })
    expect(bus.path).toHaveLength(6)
  })

  it('sin sentido 2 sigue funcionando; si fallan todos los recorridos es un error', async () => {
    expect(ok(await planTrip(O, D, deps(L1, { '1/1': baseRoutes['1/1'] })))).toHaveLength(1)
    await expect(planTrip(O, D, deps(L1, {}))).rejects.toThrow(/Sin sentido/)
  })

  it('una opción por secuencia de líneas', async () => {
    // el sentido 2 de una circular también pasa por O y luego por D: no debe salir dos veces
    const C = [stop('c1', 40.401, -3.7, ['C']), stop('c3', 40.429, -3.7, ['C'])]
    const r1 = C.map((s) => rs(s))
    const its = ok(await planTrip(O, D, deps(C, { 'C/1': r1, 'C/2': r1 })))
    expect(its).toHaveLength(1)
  })

  it('informa de las fases', async () => {
    const phases: PlanPhase[] = []
    await planTrip(O, D, deps(L1, baseRoutes, {}, { onPhase: (p) => phases.push(p) }))
    expect(phases).toEqual(['stops', 'routes', 'live'])
  })
})

describe('planTrip: transbordo', () => {
  // Línea 2 sube hacia el norte; la 3 sale hacia el este desde una parada a ~100 m de la última de la 2.
  const L2 = [stop('201', 40.401, -3.7, ['2']), stop('202', 40.41, -3.7, ['2']), stop('203', 40.4195, -3.7, ['2'])]
  const L3 = [stop('301', 40.42, -3.699, ['3']), stop('302', 40.42, -3.68, ['3']), stop('303', 40.42, -3.6605, ['3'])]
  const D2 = place('Destino', 40.42, -3.66)
  const routes: Routes = { '2/1': L2.map((s) => rs(s)), '3/1': L3.map((s) => rs(s)), '3/2': [...L3].reverse().map((s) => rs(s)) }

  it('combina dos líneas con un tramo a pie entre paradas cercanas', async () => {
    const d = deps([...L2, ...L3], routes, { '201': { '2': [arrival(300)] }, '301': { '3': [arrival(1500)] } })
    const [it] = ok(await planTrip(O, D2, d))
    expect(lines(it)).toBe('2>3')
    expect(it.transfers).toBe(1)
    expect(it.steps.map((s) => s.type)).toEqual(['walk', 'bus', 'walk', 'bus', 'walk'])
    const [a, b] = buses(it)
    expect(a).toMatchObject({ stopFrom: { id: '201' }, stopTo: { id: '203' }, live: true })
    expect(b).toMatchObject({ stopFrom: { id: '301' }, stopTo: { id: '303' }, dir: 1 })
    const transferWalk = it.steps[2] as { dist: number; from: PlanPlace; to: PlanPlace }
    expect(transferWalk.from.stopId).toBe('203')
    expect(transferWalk.to.stopId).toBe('301')
    expect(transferWalk.dist).toBeLessThan(250 * 1.3)
    // la llegada del segundo bus se mide desde que el usuario está en la parada de transbordo
    const reach = (it.steps[0] as { min: number }).min + a.waitMin + a.rideMin + (it.steps[2] as { min: number }).min
    expect(b.live).toBe(true)
    expect(b.waitMin).toBeCloseTo(25 - reach, 5)
    expect(d.arrivals.mock.calls.map(([id]) => id).sort()).toEqual(['201', '301'])
  })

  it('sin parada de transbordo a menos de 250 m no hay ruta', async () => {
    const far3 = L3.map((s) => ({ ...s, lat: (s.lat ?? 0) + 0.004 }))
    const D3 = place('Destino', 40.424, -3.66)
    const r = await planTrip(O, D3, deps([...L2, ...far3], { '2/1': routes['2/1'], '3/1': far3.map((s) => rs(s)) }))
    expect(r).toEqual({ kind: 'none', reason: 'routes' })
  })

  it('un transbordo peor que una directa con una de sus líneas se descarta', async () => {
    // la 2 se alarga hasta el destino: la directa por la 2 gana y el 2>3 sobra
    const L2long = [...L2, stop('204', 40.42, -3.68, ['2']), stop('205', 40.42, -3.661, ['2'])]
    const its = ok(await planTrip(O, D2, deps([...L2long, ...L3], { ...routes, '2/1': L2long.map((s) => rs(s)) })))
    expect(its.map(lines)).toEqual(['2'])
  })
})

describe('planTrip: casos límite', () => {
  it('a menos de 400 m sugiere ir andando sin pedir nada', async () => {
    const d = deps(L1, baseRoutes)
    const r = await planTrip(O, place('Cerca', 40.403, -3.7), d)
    expect(r.kind).toBe('walk')
    if (r.kind === 'walk') expect(r.walk.dist).toBe(Math.round(333.6 * 1.3))
    expect(d.lineStops).not.toHaveBeenCalled()
  })

  it('fuera de la red: ninguna parada a 3 km', async () => {
    expect(await planTrip(O, place('Toledo', 39.86, -4.02), deps(L1, baseRoutes))).toEqual({ kind: 'none', reason: 'outside' })
  })

  it('sin paradas a pie del origen o del destino (ni ampliando a 900 m)', async () => {
    expect(await planTrip(place('Lejos', 40.385, -3.7), D, deps(L1, baseRoutes))).toEqual({ kind: 'none', reason: 'origin' })
    expect(await planTrip(O, place('Lejos', 40.445, -3.7), deps(L1, baseRoutes))).toEqual({ kind: 'none', reason: 'destination' })
  })

  it('amplía el radio a 900 m cuando no hay paradas a 600', async () => {
    const [it] = ok(await planTrip(place('Algo lejos', 40.394, -3.7), D, deps(L1, baseRoutes)))
    expect(buses(it)[0].stopFrom.id).toBe('101')
  })
})
