import { followBus } from '../lib/busPosition'
import { liveEta, MAX_EXTRAPOLATE_MS } from '../lib/logic'
import type { RouteParams } from '../lib/types'
import { useArrivals } from './useArrivals'

// Siguiendo a un bus concreto se refresca más a menudo que en las listas.
const TRACK_REFRESH_MS = 10000

// Un bus concreto (el de la foto con la que se abrió la pantalla) seguido en los refrescos de su parada.
// `paused`: no se piden tiempos (otra pantalla encima sigue al mismo bus); al volver se refresca al momento.
export function useTrackedBus({ stop, line, bus, t }: Pick<RouteParams, 'stop' | 'line' | 'bus' | 't'>, paused = false) {
  const { data, now } = useArrivals(paused ? [] : [stop], TRACK_REFRESH_MS)
  const state = data[stop.id]
  const fresh = state?.lines && state.t > t ? state : null
  const match = fresh ? followBus(fresh.lines[line], bus, t, fresh.t) : null
  const gone = Boolean(fresh && !match)
  const current = match || bus
  const since = match && fresh ? fresh.t : t
  return {
    current, // el bus con sus últimos datos (la foto inicial hasta el primer refresco)
    since, // cuándo llegaron esos datos
    now,
    gone, // ya no figura entre los próximos de la parada
    stale: !gone && now - since > MAX_EXTRAPOLATE_MS, // la cuenta atrás está congelada
    waiting: !fresh && !state?.error, // aún no ha llegado ningún refresco posterior a la foto
    eta: gone ? NaN : liveEta(current.eta, since, now),
  }
}
