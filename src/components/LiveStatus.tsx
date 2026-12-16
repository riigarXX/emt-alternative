import { ago } from '../lib/format'
import { MAX_EXTRAPOLATE_MS } from '../lib/logic'
import type { ArrivalState } from '../lib/types'

interface Props {
  states: (ArrivalState | undefined)[]
  busy: boolean
  now: number
}

// Resume el estado de las paradas en pantalla: manda la más antigua, y los fallos se avisan.
// Con datos viejos (p. ej. guardados de otra sesión) el punto deja de latir: no están en vivo.
export function LiveStatus({ states, busy, now }: Props) {
  const failed = states.filter((s) => s?.error).length
  const times = states.map((s) => s?.t).filter((t): t is number => Boolean(t))
  const oldest = times.length ? Math.min(...times) : null
  const stale = oldest !== null && now - oldest > MAX_EXTRAPOLATE_MS
  const text = failed
    ? states.length === 1
      ? 'No se pudo actualizar'
      : `No se pudo actualizar ${failed} de ${states.length} paradas`
    : oldest !== null
      ? `Actualizado ${ago(oldest, now)}`
      : 'Cargando tiempos…'
  return (
    <p className="live">
      <i className={`dot ${busy ? 'busy' : failed ? 'failed' : stale ? 'stale' : ''}`} />
      {text}
    </p>
  )
}
