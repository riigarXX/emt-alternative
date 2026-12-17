// Lógica pura: dónde está el bus en su recorrido y qué posición se pinta en el mapa.
// El tiempo (estimateArrive) y la distancia (DistanceBus) de la EMT son su estimación de llegada; el GPS
// (geometry) llega por otro lado y suele ir retrasado respecto a ellas. Si se pintara el GPS tal cual, el
// mapa podría enseñar el bus donde estaba hace minutos mientras la cuenta atrás dice que ya llega.
import { haversine, projectOnSegment } from './geo'
import { liveEta, NO_ETA } from './logic'
import type { Arrival, LatLon, RouteStop } from './types'

// Datos del bus que ayudan a situarlo en el recorrido (todos opcionales).
export interface BusHint {
  dist?: number // metros hasta la parada (DistanceBus)
  pos?: LatLon | null // GPS
  dest?: string // destino que anuncia el bus
}

const MAX_OFF_ROUTE_M = 400 // GPS más lejos del recorrido: no sirve para situar el bus
const NEAR_TIE_M = 80 // tramos casi igual de cerca del GPS: decide la distancia de la EMT

// Cuánto más lejos de la parada (por el recorrido) puede estar el GPS que la distancia de la EMT para
// seguir fiándose de él. Cubre el error de medir por la línea recta entre paradas (más corta que la calle)
// y un GPS de unos 20-30 s de antigüedad a velocidad urbana; más allá el GPS va retrasado: un bus a 1 min
// no puede estar a 4 min de distancia. El GPS más cerca de la parada que la distancia siempre se acepta:
// solo puede ser más reciente que ella.
export const GPS_AGREE_M = 250

export interface GpsFit {
  idx: number // parada en la que empieza el tramo: la última que el bus ha pasado
  d: number // metros del GPS al tramo
  rest: number // metros por el recorrido desde la proyección del GPS hasta la parada del usuario
  gap: number // diferencia entre `rest` y la distancia de la EMT (0 sin distancia)
}

// Tramo entre paradas anteriores a la del usuario más cercano al GPS del bus. Si varios quedan casi igual
// de cerca (líneas que pasan dos veces por la misma calle), el que cuadra con la distancia de la EMT.
export function fitGps(stops: RouteStop[], userIdx: number, pos: LatLon, dist: number): GpsFit | null {
  if (!stops[userIdx]?.pos) return null
  const fits: GpsFit[] = []
  let along = 0 // metros por el recorrido desde la parada `next` hasta la del usuario
  let next = userIdx
  for (let i = userIdx - 1; i >= 0; i--) {
    const a = stops[i].pos
    const b = stops[next].pos
    if (!a || !b) continue
    const seg = haversine(a, b)
    const { d, k } = projectOnSegment(pos, a, b)
    const rest = along + (1 - k) * seg
    fits.push({ idx: i, d, rest, gap: Number.isFinite(dist) ? Math.abs(rest - dist) : 0 })
    along += seg
    next = i
  }
  const best = fits.reduce<GpsFit | null>((m, f) => (!m || f.d < m.d ? f : m), null)
  if (!best || best.d > MAX_OFF_ROUTE_M) return null
  return fits.filter((f) => f.d <= best.d + NEAR_TIE_M).reduce((m, f) => (f.gap < m.gap ? f : m))
}

// Última parada que el bus ha pasado antes de la del usuario (-1 si no se sabe).
// Con GPS, el tramo del recorrido donde cae; sin él, restando DistanceBus hacia atrás en línea recta.
export function locateBus(stops: RouteStop[], userIdx: number, bus?: BusHint): number {
  const dist = Number(bus?.dist)
  if (bus?.pos && userIdx > 0) {
    const fit = fitGps(stops, userIdx, bus.pos, dist)
    if (fit) return fit.idx
  }
  if (userIdx > 0 && Number.isFinite(dist) && dist > 0) {
    let acc = 0
    for (let k = userIdx; k > 0; k--) {
      acc += haversine(stops[k - 1].pos, stops[k].pos)
      if (acc >= dist) return k - 1
    }
    return 0
  }
  return userIdx === 0 || dist === 0 ? userIdx - 1 : -1
}

export interface RoutePoint {
  pos: LatLon
  idx: number // última parada pasada: el tramo idx → siguiente parada con coordenadas contiene `pos`
}

const lerp = (a: LatLon, b: LatLon, k: number): LatLon => ({ lat: a.lat + (b.lat - a.lat) * k, lon: a.lon + (b.lon - a.lon) * k })

// Punto del recorrido a `dist` metros antes de la parada del usuario, por la línea entre paradas (las que
// no tienen coordenadas se saltan). Más allá del inicio del recorrido se queda en la primera parada.
// null sin distancia válida, en la primera parada del recorrido o sin coordenadas en la del usuario.
export function routePoint(stops: RouteStop[], userIdx: number, dist: number): RoutePoint | null {
  let b = stops[userIdx]?.pos
  if (!b || userIdx <= 0 || !Number.isFinite(dist) || dist < 0) return null
  let left = dist
  let first = -1
  for (let i = userIdx - 1; i >= 0; i--) {
    const a = stops[i].pos
    if (!a) continue
    const seg = haversine(a, b)
    if (left <= seg) return { pos: lerp(b, a, seg > 0 ? left / seg : 0), idx: i }
    left -= seg
    b = a
    first = i
  }
  return first >= 0 ? { pos: b, idx: first } : null
}

// 'gps': GPS del bus. 'distance': punto del recorrido a la distancia que da la EMT.
// 'stop': sin geometría para interpolar, la parada que el bus acaba de pasar.
export type BusSource = 'gps' | 'distance' | 'stop'

export interface BusFix extends RoutePoint {
  source: BusSource
  rest: number // metros por el recorrido hasta la parada del usuario (NaN si no se sabe: no se extrapola)
}

// Qué posición se pinta: el GPS si cuadra con la distancia de la EMT (o va por delante); si va retrasado,
// el punto que corresponde a la distancia. `idx` es coherente con el punto elegido.
export function chooseBusFix(stops: RouteStop[], userIdx: number, dist: number, gps: LatLon | null): BusFix | null {
  const along = routePoint(stops, userIdx, dist)
  const byDist = (p: RoutePoint): BusFix => ({ ...p, source: 'distance', rest: dist })
  if (gps) {
    const fit = userIdx > 0 ? fitGps(stops, userIdx, gps, dist) : null
    if (fit) {
      return !along || fit.rest - dist <= GPS_AGREE_M ? { pos: gps, idx: fit.idx, source: 'gps', rest: fit.rest } : byDist(along)
    }
    // GPS fuera del recorrido (p. ej. un desvío): la línea recta hasta la parada es lo mínimo que le queda
    const user = stops[userIdx]?.pos
    const tooFar = along && user && haversine(gps, user) - dist > GPS_AGREE_M
    return tooFar ? byDist(along) : { pos: gps, idx: along?.idx ?? -1, source: 'gps', rest: NaN }
  }
  if (along) return byDist(along)
  const idx = locateBus(stops, userIdx, { dist })
  const pos = idx >= 0 ? stops[idx]?.pos : null
  return pos ? { pos, idx, source: 'stop', rest: NaN } : null
}

// Por debajo de esta velocidad media (3,6 km/h, paso de peatón) un bus no está circulando hacia la parada.
// La velocidad comercial de la EMT ronda los 13 km/h y en un atasco serio baja a 5-7 km/h (1,4-2 m/s):
// ninguno de los dos queda por debajo.
export const MIN_BUS_SPEED_MS = 1
// La regla de velocidad solo se aplica a llegadas de más de 5 min: a pocos minutos un semáforo o la espera
// en una parada pesan tanto que la velocidad media no dice nada (100 m en 3 min es normal).
export const MIN_SPEED_CHECK_ETA_S = 300

// La distancia (y con ella el GPS) no describe un bus circulando hacia la parada: la EMT marca un tipo de
// posición distinto del normal ("0"; del resto no hay documentación fiable) o la velocidad que implican
// distancia y tiempo es imposible (p. ej. 372 m en 22 min: lo probable es que espere en cabecera su hora de
// salida). El tiempo (estimateArrive) sigue valiendo: solo la posición queda en duda.
export function implausibleFix(dist: number, eta: number, positionType?: string): boolean {
  if (positionType !== undefined && positionType !== '0') return true
  if (!Number.isFinite(dist) || dist < 0 || !Number.isFinite(eta) || eta >= NO_ETA) return false
  return eta > MIN_SPEED_CHECK_ETA_S && dist / eta < MIN_BUS_SPEED_MS
}

export const positionReliable = (bus: Pick<Arrival, 'dist' | 'eta' | 'posType'>): boolean =>
  !implausibleFix(bus.dist, bus.eta, bus.posType)

// Distancia que se puede enseñar como cierta: NaN si la posición está en duda (fmtDist la deja en blanco).
export const shownDist = (bus: Pick<Arrival, 'dist' | 'eta' | 'posType'>): number => (positionReliable(bus) ? bus.dist : NaN)

// Bus con la posición en duda: ni su distancia ni la cuenta atrás sirven para situarlo o avanzarlo. Su GPS,
// solo si cae cerca del recorrido anterior a la parada del usuario; si no, no se pinta.
export function gpsOnRoute(stops: RouteStop[], userIdx: number, gps: LatLon | null): BusFix | null {
  const fit = gps && userIdx > 0 ? fitGps(stops, userIdx, gps, NaN) : null
  return gps && fit ? { pos: gps, idx: fit.idx, source: 'gps', rest: NaN } : null
}

// Metros que le quedan ahora a un bus que estaba a `rest` cuando la EMT daba `eta` segundos (instante `t`):
// se descuentan al ritmo de la cuenta atrás (liveEta, con su mismo tope MAX_EXTRAPOLATE_MS).
export function liveRest(rest: number, eta: number, t: number, now: number): number {
  if (!Number.isFinite(rest) || !Number.isFinite(eta) || eta <= 0 || eta >= NO_ETA) return rest
  return Math.max(0, Math.min(rest, (rest * liveEta(eta, t, now)) / eta))
}

export interface BusReading {
  dist: number
  eta: number
  gps: LatLon | null
  t: number // cuándo llegó el dato
  reliable?: boolean // false: posición en duda (positionReliable); por defecto se da por buena
}

// Posición del bus ahora: la elegida con el último dato y avanzada por el recorrido al ritmo de la cuenta
// atrás, para que entre refrescos el bus no se quede quieto mientras el tiempo baja. El GPS se desplaza lo
// mismo que avanzaría su proyección en el recorrido, así no salta a la línea entre paradas.
// Con la posición en duda, solo su GPS si cae en el recorrido, sin avanzarlo (gpsOnRoute).
export function placeBus(stops: RouteStop[], userIdx: number, { dist, eta, gps, t, reliable = true }: BusReading, now: number): BusFix | null {
  if (!reliable) return gpsOnRoute(stops, userIdx, gps)
  const fix = chooseBusFix(stops, userIdx, dist, gps)
  if (!fix || !Number.isFinite(fix.rest)) return fix
  const rest = liveRest(fix.rest, eta, t, now)
  if (rest === fix.rest) return fix
  const to = routePoint(stops, userIdx, rest)
  if (!to) return fix
  if (fix.source !== 'gps') return { ...fix, ...to, rest }
  const from = routePoint(stops, userIdx, fix.rest)
  if (!from) return fix
  const pos = { lat: fix.pos.lat + to.pos.lat - from.pos.lat, lon: fix.pos.lon + to.pos.lon - from.pos.lon }
  return { ...fix, pos, idx: to.idx, rest }
}

// Margen para reconocer, sin identificador de vehículo, al mismo bus en un refresco.
const FOLLOW_MIN_TOL_S = 180
const FOLLOW_TOL_RATIO = 0.5

// El mismo bus en los tiempos nuevos (recibidos en `at`) que el que se recibió en `t`. Con identificador,
// el que lo tenga. Sin él no vale el primero sin identificador (sería el siguiente bus, quizá otro): el
// que llega más cerca de cuando se esperaba al seguido, dentro de un margen; si no, ya no figura.
export function followBus(list: Arrival[] | undefined, bus: Arrival, t: number, at: number): Arrival | null {
  if (!list?.length) return null
  if (bus.bus !== undefined) return list.find((a) => a.bus === bus.bus) ?? null
  if (!Number.isFinite(bus.eta) || bus.eta >= NO_ETA) return null
  const expected = bus.eta - Math.max(0, at - t) / 1000
  const tol = Math.max(FOLLOW_MIN_TOL_S, bus.eta * FOLLOW_TOL_RATIO)
  let best: Arrival | null = null
  for (const a of list) {
    if (a.bus !== undefined || !Number.isFinite(a.eta) || a.eta >= NO_ETA) continue
    if (!best || Math.abs(a.eta - expected) < Math.abs(best.eta - expected)) best = a
  }
  return best && Math.abs(best.eta - expected) <= tol ? best : null
}

// Por debajo de esta distancia dos puntos se consideran el mismo: no dan rumbo.
const SAME_POINT_M = 1

// Rumbo de brújula de a hacia b (0 = norte, 90 = este), en el plano local: a escala de ciudad basta.
// null si están en el mismo punto.
export function bearing(a: LatLon, b: LatLon): number | null {
  if (haversine(a, b) < SAME_POINT_M) return null
  const dx = (b.lon - a.lon) * Math.cos((((a.lat + b.lat) / 2) * Math.PI) / 180)
  const dy = b.lat - a.lat
  return ((Math.atan2(dx, dy) * 180) / Math.PI + 360) % 360
}

// Hacia dónde mira el bus pintado en `at`: hacia la siguiente parada del recorrido con coordenadas que no
// sea su propio punto (sobre una parada, el tramo que sigue). Sin tramo conocido (idx < 0, p. ej. un GPS
// fuera del recorrido), hacia la parada del usuario. Si el recorrido no da rumbo, el de su último
// desplazamiento desde `prev`. null si nada lo da: el llamador conserva el rumbo que tuviera.
export function busHeading(stops: RouteStop[], userIdx: number, at: RoutePoint, prev?: LatLon | null): number | null {
  if (at.idx < 0) {
    const user = stops[userIdx]?.pos
    const h = user ? bearing(at.pos, user) : null
    if (h !== null) return h
  } else {
    for (let i = at.idx + 1; i < stops.length; i++) {
      const b = stops[i].pos
      const h = b ? bearing(at.pos, b) : null
      if (h !== null) return h
    }
  }
  return prev ? bearing(prev, at.pos) : null
}
