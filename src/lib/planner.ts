// Planificador "Cómo llegar" de A a B solo con bus EMT. Lógica pura: la red (recorridos y llegadas)
// entra por `PlanDeps`, así que se prueba con datos inventados.
//
// Idea: paradas a pie de origen y destino → líneas candidatas → recorrido de cada línea y sentido →
// directas (subir antes de bajar en el mismo sentido) y con un transbordo (parada de A tras subir a
// ≤ MAX_TRANSFER_M de una parada de B antes de bajar). Se ordena con esperas estimadas y, para las
// mejores, se consultan las llegadas en vivo y se vuelve a ordenar.
import { haversine } from './geo'
import { NO_ETA } from './logic'
import type { LatLon, LineArrivals, RouteStop, Stop } from './types'

/* ---------- parámetros ---------- */
export const WALK_RADIUS_M = 600 // radio a pie hasta una parada
export const WALK_RADIUS_MAX_M = 900 // si con el normal no hay paradas o rutas
export const WALK_SPEED_M_MIN = 80 // 4.8 km/h
export const WALK_DETOUR = 1.3 // las calles no van en línea recta
export const BUS_SPEED_M_MIN = 13000 / 60 // 13 km/h de media
export const BUS_DISTANCE_FACTOR = 1.2 // el bus tampoco va en línea recta entre paradas
export const STOP_DWELL_MIN = 20 / 60 // por cada parada intermedia
export const MAX_TRANSFER_M = 250
export const WALK_ONLY_M = 400 // más cerca que esto, mejor andar
export const OUTSIDE_M = 3000 // sin ninguna parada a esta distancia: fuera de la red de la EMT
export const TRANSFER_PENALTY_MIN = 5
export const WALK_PENALTY = 0.3 // minutos de penalización por minuto andando
export const ESTIMATED_WAIT_MIN = 8 // espera supuesta sin tiempo en vivo (conservadora)
export const MAX_LINES = 30
export const FETCH_CONCURRENCY = 6
export const LIVE_CHECKS = 5
export const MAX_ITINERARIES = 5

/* ---------- tipos ---------- */
export interface PlanPlace extends LatLon {
  label: string
  stopId?: string
}

export interface WalkStep {
  type: 'walk'
  from: PlanPlace
  to: PlanPlace
  dist: number // metros estimados (con el rodeo)
  min: number
}

export type PlanStop = Stop & LatLon

export interface BusStep {
  type: 'bus'
  line: string
  dir: 1 | 2
  destino: string // última parada del sentido
  stopFrom: PlanStop
  stopTo: PlanStop
  nStops: number // paradas que se recorren (sin contar la de subida)
  waitMin: number
  live: boolean // la espera sale de las llegadas en vivo
  rideMin: number
  path: LatLon[] // paradas del tramo, para el mapa
}

export type PlanStep = WalkStep | BusStep

export interface Itinerary {
  key: string
  steps: PlanStep[]
  totalMin: number
  arrival: number // ms
  walkM: number
  transfers: number
  live: boolean // todas las esperas son en vivo
}

export type PlanPhase = 'stops' | 'routes' | 'live'

export type PlanResult =
  | { kind: 'walk'; walk: WalkStep }
  | { kind: 'none'; reason: 'outside' | 'origin' | 'destination' | 'routes' }
  | { kind: 'ok'; itineraries: Itinerary[] }

export interface PlanDeps {
  stops: Stop[]
  lineStops: (line: string, dir: 1 | 2) => Promise<RouteStop[]>
  arrivals: (stopId: string) => Promise<LineArrivals>
  now?: number
  onPhase?: (p: PlanPhase) => void
}

/* ---------- utilidades ---------- */
const walkM = (straight: number) => straight * WALK_DETOUR
const walkMin = (straight: number) => walkM(straight) / WALK_SPEED_M_MIN
const weighted = (min: number) => min * (1 + WALK_PENALTY)

const located = (s: Stop): s is PlanStop => Number.isFinite(s.lat) && Number.isFinite(s.lon)
const dist = (a: LatLon, b: LatLon) => haversine(a, b)

// Ejecuta las tareas con como mucho `n` a la vez.
export async function mapLimit<T, R>(items: T[], n: number, fn: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length)
  let next = 0
  const worker = async () => {
    while (next < items.length) {
      const i = next++
      out[i] = await fn(items[i])
    }
  }
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, worker))
  return out
}

export interface NearStop {
  stop: PlanStop
  dist: number // metros en línea recta
}

export function stopsNear(stops: Stop[], p: LatLon, radius: number): NearStop[] {
  const out: NearStop[] = []
  for (const s of stops) {
    if (!located(s)) continue
    const d = dist(p, s)
    if (d <= radius) out.push({ stop: s, dist: d })
  }
  return out.sort((a, b) => a.dist - b.dist)
}

const nearestDist = (stops: Stop[], p: LatLon) => {
  let best = Infinity
  for (const s of stops) if (located(s)) best = Math.min(best, dist(p, s))
  return best
}

// Líneas que pasan por las paradas cercanas: primero las que están en los dos extremos (posibles
// directas), después las de un solo extremo alternando origen y destino por cercanía.
export function candidateLines(origin: NearStop[], dest: NearStop[], max = MAX_LINES): string[] {
  const firstSeen = (near: NearStop[]) => {
    const m = new Map<string, number>()
    for (const n of near) for (const l of n.stop.lines) if (!m.has(l)) m.set(l, n.dist)
    return m
  }
  const o = firstSeen(origin)
  const d = firstSeen(dest)
  const both = [...o.keys()].filter((l) => d.has(l)).sort((a, b) => o.get(a)! + d.get(a)! - (o.get(b)! + d.get(b)!))
  const onlyO = [...o.keys()].filter((l) => !d.has(l))
  const onlyD = [...d.keys()].filter((l) => !o.has(l))
  const out = [...both]
  for (let i = 0; i < Math.max(onlyO.length, onlyD.length); i++) {
    if (onlyO[i]) out.push(onlyO[i])
    if (onlyD[i]) out.push(onlyD[i])
  }
  return out.slice(0, max)
}

/* ---------- recorridos preparados ---------- */
export interface LineRoute {
  line: string
  dir: 1 | 2
  stops: RouteStop[]
}

interface Prepared extends LineRoute {
  pos: (LatLon | null)[]
  cumT: number[] // ride(i, j) = cumT[j] - cumT[i] - STOP_DWELL_MIN
}

function prepare(r: LineRoute, byId: Map<string, Stop>): Prepared {
  const pos = r.stops.map((s) => {
    if (s.pos) return s.pos
    const l = byId.get(s.id)
    return l && located(l) ? { lat: l.lat, lon: l.lon } : null
  })
  const cumT: number[] = []
  let cum = 0
  let last: LatLon | null = null
  pos.forEach((p, k) => {
    // sin posición se suma el tramo cuando aparece la siguiente parada con coordenadas
    if (p && last) cum += dist(last, p)
    if (p) last = p
    cumT.push((cum * BUS_DISTANCE_FACTOR) / BUS_SPEED_M_MIN + k * STOP_DWELL_MIN)
  })
  return { ...r, pos, cumT }
}

const ride = (r: Prepared, i: number, j: number) => r.cumT[j] - r.cumT[i] - STOP_DWELL_MIN

/* ---------- candidatos (con esperas estimadas) ---------- */
interface Board {
  route: Prepared
  from: number
  to: number
}

interface Candidate {
  legs: Board[] // 1 o 2
  score: number
}

interface Ends {
  origin: LatLon
  dest: LatLon
  radiusO: number
  radiusD: number
}

// Distancia a pie (minutos ponderados) desde cada parada del recorrido a un punto, o Infinity si queda lejos.
const walkCosts = (r: Prepared, p: LatLon, radius: number) =>
  r.pos.map((q) => {
    if (!q) return Infinity
    const d = dist(p, q)
    return d <= radius ? weighted(walkMin(d)) : Infinity
  })

function directs(routes: Prepared[], e: Ends): Candidate[] {
  const out: Candidate[] = []
  for (const r of routes) {
    const wo = walkCosts(r, e.origin, e.radiusO)
    const wd = walkCosts(r, e.dest, e.radiusD)
    let best: Candidate | null = null
    for (let i = 0; i < r.stops.length; i++) {
      if (wo[i] === Infinity) continue
      for (let j = i + 1; j < r.stops.length; j++) {
        // en las circulares la primera y la última pueden ser la misma parada
        if (wd[j] === Infinity || r.stops[j].id === r.stops[i].id) continue
        const score = wo[i] + ESTIMATED_WAIT_MIN + ride(r, i, j) + wd[j]
        if (!best || score < best.score) best = { legs: [{ route: r, from: i, to: j }], score }
      }
    }
    if (best) out.push(best)
  }
  return out
}

// Coste ponderado mínimo para estar en cada parada del recorrido A (subiendo cerca del origen).
function reachA(r: Prepared, wo: number[]) {
  const cost = new Array<number>(r.stops.length).fill(Infinity)
  const board = new Array<number>(r.stops.length).fill(-1)
  let min = Infinity
  let arg = -1
  for (let k = 0; k < r.stops.length; k++) {
    if (arg >= 0 && r.stops[k].id !== r.stops[arg].id) {
      cost[k] = min + r.cumT[k] - STOP_DWELL_MIN
      board[k] = arg
    }
    const v = wo[k] - r.cumT[k]
    if (v < min) {
      min = v
      arg = k
    }
  }
  return { cost, board }
}

// Coste ponderado mínimo desde cada parada del recorrido B hasta el destino.
function toDestB(r: Prepared, wd: number[]) {
  const n = r.stops.length
  const cost = new Array<number>(n).fill(Infinity)
  const alight = new Array<number>(n).fill(-1)
  let min = Infinity
  let arg = -1
  for (let m = n - 1; m >= 0; m--) {
    if (arg >= 0 && r.stops[m].id !== r.stops[arg].id) {
      cost[m] = min - r.cumT[m] - STOP_DWELL_MIN
      alight[m] = arg
    }
    const v = r.cumT[m] + wd[m]
    if (v < min) {
      min = v
      arg = m
    }
  }
  return { cost, alight }
}

const TRANSFER_DEG = MAX_TRANSFER_M / 111000 // descarte rápido por latitud antes de la distancia real

function transfers(routes: Prepared[], e: Ends): Candidate[] {
  const as = routes
    .map((r) => ({ r, ...reachA(r, walkCosts(r, e.origin, e.radiusO)) }))
    .filter((a) => a.cost.some((c) => c < Infinity))
  const bs = routes
    .map((r) => ({ r, ...toDestB(r, walkCosts(r, e.dest, e.radiusD)) }))
    .filter((b) => b.cost.some((c) => c < Infinity))
  const out: Candidate[] = []
  for (const a of as) {
    for (const b of bs) {
      if (a.r.line === b.r.line) continue
      let best: Candidate | null = null
      for (let k = 0; k < a.r.stops.length; k++) {
        const pk = a.r.pos[k]
        if (!pk || a.cost[k] === Infinity) continue
        for (let m = 0; m < b.r.stops.length; m++) {
          const pm = b.r.pos[m]
          if (!pm || b.cost[m] === Infinity || Math.abs(pk.lat - pm.lat) > TRANSFER_DEG) continue
          const d = dist(pk, pm)
          if (d > MAX_TRANSFER_M) continue
          const score = a.cost[k] + ESTIMATED_WAIT_MIN + weighted(walkMin(d)) + ESTIMATED_WAIT_MIN + b.cost[m] + TRANSFER_PENALTY_MIN
          if (!best || score < best.score) {
            best = { legs: [{ route: a.r, from: a.board[k], to: k }, { route: b.r, from: m, to: b.alight[m] }], score }
          }
        }
      }
      if (best) out.push(best)
    }
  }
  return out
}

const keyOf = (c: { legs: Board[] }) => c.legs.map((l) => l.route.line).join('>')

// Una sola variante por secuencia de líneas; fuera los transbordos peores que una directa con una de sus líneas.
function pickCandidates<T extends { legs: Board[]; score: number }>(list: T[], max: number): T[] {
  const sorted = [...list].sort((a, b) => a.score - b.score)
  const seen = new Set<string>()
  const directLines: { line: string; score: number }[] = []
  const out: T[] = []
  for (const c of sorted) {
    const key = keyOf(c)
    if (seen.has(key)) continue
    if (c.legs.length > 1 && directLines.some((d) => d.score <= c.score && c.legs.some((l) => l.route.line === d.line))) continue
    seen.add(key)
    if (c.legs.length === 1) directLines.push({ line: c.legs[0].route.line, score: c.score })
    out.push(c)
    if (out.length >= max) break
  }
  return out
}

/* ---------- itinerario final ---------- */
type Waits = (stopId: string, line: string, reachMin: number) => Promise<{ waitMin: number; live: boolean }>

// Primer bus de la línea que llega después de que el usuario pueda estar en la parada.
export function waitFrom(arr: LineArrivals | null, line: string, reachMin: number): { waitMin: number; live: boolean } {
  const etas = (arr?.[line] || []).map((a) => a.eta).filter((s) => Number.isFinite(s) && s >= 0 && s < NO_ETA)
  const next = etas.map((s) => s / 60).filter((m) => m >= reachMin).sort((a, b) => a - b)[0]
  return next === undefined ? { waitMin: ESTIMATED_WAIT_MIN, live: false } : { waitMin: next - reachMin, live: true }
}

const toPlace = (s: PlanStop): PlanPlace => ({ label: s.name || `Parada ${s.id}`, lat: s.lat, lon: s.lon, stopId: s.id })

function walkStep(from: PlanPlace, to: PlanPlace): WalkStep {
  const d = dist(from, to)
  return { type: 'walk', from, to, dist: Math.round(walkM(d)), min: walkMin(d) }
}

async function build(c: Candidate, origin: PlanPlace, dest: PlanPlace, byId: Map<string, Stop>, waits: Waits, now: number): Promise<{ it: Itinerary; score: number }> {
  const asStop = (r: Prepared, k: number): PlanStop => {
    const rs = r.stops[k]
    const s = byId.get(rs.id)
    const p = r.pos[k]!
    return { id: rs.id, name: rs.name || s?.name || `Parada ${rs.id}`, lines: s?.lines.length ? s.lines : [r.line], lat: p.lat, lon: p.lon }
  }
  const steps: PlanStep[] = []
  let here = origin
  let t = 0
  let score = 0
  for (const leg of c.legs) {
    const r = leg.route
    const from = asStop(r, leg.from)
    const to = asStop(r, leg.to)
    const walk = walkStep(here, toPlace(from))
    if (walk.dist > 0) steps.push(walk)
    t += walk.min
    score += weighted(walk.min)
    const w = await waits(from.id, r.line, t)
    const rideMin = ride(r, leg.from, leg.to)
    t += w.waitMin + rideMin
    score += w.waitMin + rideMin
    steps.push({
      type: 'bus',
      line: r.line,
      dir: r.dir,
      destino: r.stops[r.stops.length - 1]?.name || '',
      stopFrom: from,
      stopTo: to,
      nStops: leg.to - leg.from,
      waitMin: w.waitMin,
      live: w.live,
      rideMin,
      path: r.pos.slice(leg.from, leg.to + 1).filter((p): p is LatLon => p !== null),
    })
    here = toPlace(to)
  }
  const last = walkStep(here, dest)
  if (last.dist > 0) steps.push(last)
  t += last.min
  score += weighted(last.min) + (c.legs.length - 1) * TRANSFER_PENALTY_MIN
  const totalMin = Math.max(1, Math.round(t))
  const buses = steps.filter((s): s is BusStep => s.type === 'bus')
  const it: Itinerary = {
    key: `${keyOf(c)}@${c.legs.map((l) => l.route.stops[l.from].id).join('+')}`,
    steps,
    totalMin,
    arrival: now + totalMin * 60000,
    walkM: steps.reduce((m, s) => m + (s.type === 'walk' ? s.dist : 0), 0),
    transfers: c.legs.length - 1,
    live: buses.every((b) => b.live),
  }
  return { it, score }
}

/* ---------- planificador completo ---------- */
export async function planTrip(origin: PlanPlace, dest: PlanPlace, deps: PlanDeps): Promise<PlanResult> {
  const now = deps.now ?? Date.now()
  deps.onPhase?.('stops')
  const direct = dist(origin, dest)
  if (direct < WALK_ONLY_M) return { kind: 'walk', walk: walkStep(origin, dest) }
  if (nearestDist(deps.stops, origin) > OUTSIDE_M || nearestDist(deps.stops, dest) > OUTSIDE_M) return { kind: 'none', reason: 'outside' }

  const byId = new Map(deps.stops.map((s) => [s.id, s]))
  const loaded = new Map<string, LineRoute[]>()
  let failures = 0
  let attempts = 0
  let lastError: unknown
  const load = async (lines: string[]) => {
    const pending = lines.filter((l) => !loaded.has(l))
    const jobs = pending.flatMap((line) => ([1, 2] as const).map((dir) => ({ line, dir })))
    const got = await mapLimit(jobs, FETCH_CONCURRENCY, async ({ line, dir }) => {
      attempts++
      try {
        return { line, dir, stops: await deps.lineStops(line, dir) }
      } catch (e) {
        // un sentido 2 inexistente falla igual que un corte de red: solo es un error si falla todo
        failures++
        lastError = e
        return { line, dir, stops: [] as RouteStop[] }
      }
    })
    for (const l of pending) loaded.set(l, [])
    for (const r of got) if (r.stops.length > 1) loaded.get(r.line)!.push(r)
  }

  let candidates: Candidate[] = []
  for (const radius of [WALK_RADIUS_M, WALK_RADIUS_MAX_M]) {
    let nearO = stopsNear(deps.stops, origin, radius)
    let nearD = stopsNear(deps.stops, dest, radius)
    let radiusO = radius
    let radiusD = radius
    if (!nearO.length) nearO = stopsNear(deps.stops, origin, (radiusO = WALK_RADIUS_MAX_M))
    if (!nearD.length) nearD = stopsNear(deps.stops, dest, (radiusD = WALK_RADIUS_MAX_M))
    if (!nearO.length) return { kind: 'none', reason: 'origin' }
    if (!nearD.length) return { kind: 'none', reason: 'destination' }
    const lines = candidateLines(nearO, nearD)
    deps.onPhase?.('routes')
    await load(lines)
    if (attempts > 0 && failures === attempts) throw lastError instanceof Error ? lastError : new Error('No se pudieron descargar los recorridos')
    const routes = lines.flatMap((l) => loaded.get(l) ?? [])
    const prepared = routes.map((r) => prepare(r, byId))
    const ends = { origin, dest, radiusO, radiusD }
    candidates = pickCandidates([...directs(prepared, ends), ...transfers(prepared, ends)], LIVE_CHECKS)
    if (candidates.length) break
  }
  if (!candidates.length) return { kind: 'none', reason: 'routes' }

  deps.onPhase?.('live')
  const arrivalsBy = new Map<string, Promise<LineArrivals | null>>()
  const fetched = (stopId: string) => {
    let p = arrivalsBy.get(stopId)
    if (!p) arrivalsBy.set(stopId, (p = deps.arrivals(stopId).catch(() => null)))
    return p
  }
  // se piden de una vez las llegadas de todas las paradas de subida (pocas, ≤ 2 por opción)
  const boardIds = [...new Set(candidates.flatMap((c) => c.legs.map((l) => l.route.stops[l.from].id)))]
  await mapLimit(boardIds, FETCH_CONCURRENCY, fetched)
  const waits: Waits = async (stopId, line, reach) => waitFrom(await fetched(stopId), line, reach)
  const built = await Promise.all(candidates.map((c) => build(c, origin, dest, byId, waits, now)))
  const itineraries = built
    .sort((a, b) => a.score - b.score)
    .slice(0, MAX_ITINERARIES)
    .map((b) => b.it)
  return { kind: 'ok', itineraries }
}
