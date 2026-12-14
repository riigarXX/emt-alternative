import { ago } from '../lib/format'
import type { ArrivalState } from '../lib/types'

interface Props {
  states: (ArrivalState | undefined)[]
  busy: boolean
  now: number
}

// Resume el estado de las paradas en pantalla: manda la más antigua, y los fallos se avisan.
export function LiveStatus({ states, busy, now }: Props) {
  const failed = states.filter((s) => s?.error).length
  const times = states.map((s) => s?.t).filter((t): t is number => Boolean(t))
  const text = failed
    ? states.length === 1
      ? 'No se pudo actualizar'
      : `No se pudo actualizar ${failed} de ${states.length} paradas`
    : times.length
      ? `Actualizado ${ago(Math.min(...times), now)}`
      : 'Cargando tiempos…'
  return (
    <p className="live">
      <i className={`dot ${busy ? 'busy' : failed ? 'failed' : ''}`} />
      {text}
    </p>
  )
}
