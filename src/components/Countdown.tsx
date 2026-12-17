import { useEffect, useRef, useState } from 'react'
import { useTrackedBus } from '../hooks/useTrackedBus'
import { positionReliable } from '../lib/busPosition'
import { useWakeLock } from '../hooks/useWakeLock'
import { ago, buzz, clockSpeech, fmtClock, fmtDist, fmtEta, lineKind } from '../lib/format'
import { countdownCue, type CountdownCue } from '../lib/logic'
import type { RouteParams } from '../lib/types'
import { Icon, I } from './Icon'
import { LineChip } from './LineChip'

// Cada aviso suena una sola vez y uno posterior ya no deja sonar al anterior (tras «Ahora» no hay «1 minuto»).
const CUE_LEVEL: Record<CountdownCue, number> = { minute: 1, now: 2 }
const CUE_BUZZ: Record<CountdownCue, number[]> = { minute: [60, 60, 60], now: [120, 80, 120, 80, 240] }

// Ocupar toda la pantalla del dispositivo, solo a petición. En iOS no existe: no se ofrece.
function useFullscreen() {
  const [on, setOn] = useState(() => Boolean(document.fullscreenElement))
  useEffect(() => {
    const sync = () => setOn(Boolean(document.fullscreenElement))
    document.addEventListener('fullscreenchange', sync)
    return () => {
      document.removeEventListener('fullscreenchange', sync)
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => {})
    }
  }, [])
  const toggle = () => {
    buzz()
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {})
    else void document.documentElement.requestFullscreen?.().catch(() => {})
  }
  return { supported: Boolean(document.fullscreenEnabled), on, toggle }
}

/* ---------- Cuenta atrás a pantalla completa ---------- */
export function Countdown({ stop, line, bus, dest, t, onClose }: RouteParams & { onClose: () => void }) {
  const { current, since, now, gone, stale, waiting, eta } = useTrackedBus({ stop, line, bus, t })
  // una foto ya caducada (p. ej. al recargar la página) no se enseña como cuenta atrás hasta el primer refresco
  const loading = waiting && stale
  const full = useFullscreen()
  const closeBtn = useRef<HTMLButtonElement>(null)

  useWakeLock(true)

  // el foco entra en la pantalla y, al cerrarla, vuelve a donde estaba
  useEffect(() => {
    const before = document.activeElement
    closeBtn.current?.focus()
    return () => { if (before instanceof HTMLElement && before.isConnected) before.focus() }
  }, [])

  const prev = useRef<number>()
  const level = useRef(0)
  useEffect(() => {
    if (loading) return
    const cue = countdownCue(prev.current, eta)
    prev.current = eta
    if (cue && CUE_LEVEL[cue] > level.current) {
      level.current = CUE_LEVEL[cue]
      buzz(CUE_BUZZ[cue])
    }
  }, [eta, loading])

  const state = gone ? 'is-gone' : loading ? 'is-loading' : stale ? 'is-stale' : ''
  const dist = fmtDist(current.dist)
  const reliable = positionReliable(current)

  return (
    <div className={`countdown kind-${lineKind(line)} ${state}`} role="dialog" aria-modal="true" aria-label={`Cuenta atrás de la línea ${line}`}>
      <div className="countdown-head">
        <LineChip line={line} />
        <div className="countdown-title">
          <strong>{dest || current.dest || `Línea ${line}`}</strong>
          <small>Parada {stop.id} · {stop.name}</small>
        </div>
        {full.supported && (
          <button type="button" className={`icon-btn light ${full.on ? 'on' : ''}`} aria-label="Ocupar toda la pantalla" aria-pressed={full.on} onClick={full.toggle}>
            <Icon d={full.on ? I.fullscreenExit : I.fullscreen} size={20} />
          </button>
        )}
        <button ref={closeBtn} type="button" className="icon-btn light" aria-label="Cerrar cuenta atrás" onClick={onClose}>
          <Icon d={I.close} size={20} />
        </button>
      </div>

      <div className="countdown-body">
        {gone ? (
          <div className="countdown-gone">
            <p role="status">El autobús ya no figura entre los próximos</p>
            <button type="button" className="primary" onClick={onClose}>Volver</button>
          </div>
        ) : loading ? (
          <p className="countdown-loading" role="status">Cargando…</p>
        ) : (
          <>
            <div className={`countdown-clock ${fmtEta(eta).cls}`} role="timer" aria-live="off" aria-atomic="true">
              {fmtClock(eta)}
            </div>
            {dist && reliable && <p className="countdown-dist"><strong>{dist}</strong> hasta tu parada{current.bus ? ` · bus ${current.bus}` : ''}</p>}
            {dist && !reliable && <p className="countdown-dist">Distancia no disponible{current.bus ? ` · bus ${current.bus}` : ''}</p>}
            {stale && <p className="stale-note countdown-stale" role="status">Datos de {ago(since, now)}. La cuenta atrás está parada.</p>}
          </>
        )}
      </div>

      <p className="sr-only" aria-live="polite">{gone || loading ? '' : clockSpeech(eta)}</p>
    </div>
  )
}
