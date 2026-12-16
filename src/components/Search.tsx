import { useMemo, useState } from 'react'
import { useReturnFocus, useStopReturn } from '../hooks/useStopReturn'
import { useStops } from '../hooks/useStops'
import { searchStops } from '../lib/api'
import { allLines, searchLines } from '../lib/lines'
import type { GeoPos, LineParams, RouteParams, Stop } from '../lib/types'
import { Icon, I } from './Icon'
import { LineChip } from './LineChip'
import { LineView } from './LineView'
import { StopRow, StopsError } from './StopRow'
import { StopView, type StopTools } from './StopView'

interface Props {
  open: Stop | undefined
  onOpen: (s: Stop) => void
  line: LineParams | undefined
  onOpenLine: (line: string) => void
  onLineChange: (patch: Partial<Pick<LineParams, 'dir' | 'view'>>) => void
  userPos: GeoPos | null
  recents: Stop[]
  onClearRecents: () => void
  onBack: () => void
  isFav: (id: string) => boolean
  toggleFav: (s: Stop) => void
  onOpenRoute: (r: RouteParams) => void
  tools: StopTools
}

/* ---------- Buscador ---------- */
export function Search({ open, onOpen, line, onOpenLine, onLineChange, userPos, recents, onClearRecents, onBack, isFav, toggleFav, onOpenRoute, tools }: Props) {
  const [q, setQ] = useState('')
  const { stops, err, retry } = useStops()
  const results = useMemo(() => (stops ? searchStops(stops, q) : []), [stops, q])
  const lines = useMemo(() => (stops ? allLines(stops) : []), [stops])
  const lineResults = useMemo(() => searchLines(lines, q), [lines, q])
  const byId = useMemo(() => new Map((stops || []).map((s) => [s.id, s])), [stops])
  // con el listado a mano se pintan el nombre y las líneas de hoy, no los guardados al abrirla
  const recentStops = useMemo(() => recents.map((r) => byId.get(r.id) || r), [recents, byId])
  // la parada puede abrirse desde los resultados o desde una línea: al cerrarla se vuelve a quien la abrió
  const openStop = useStopReturn(open, onOpen)
  const rememberLine = useReturnFocus(line?.line)
  const openLine = (l: string) => {
    rememberLine(`line-${l}`)
    onOpenLine(l)
  }

  if (open) {
    return <StopView stop={open} fav={isFav(open.id)} onToggleFav={() => toggleFav(open)} onBack={onBack} onOpenRoute={onOpenRoute} tools={tools} />
  }
  if (line) {
    return (
      <LineView key={line.line} {...line} byId={byId} userPos={userPos} isFav={isFav} onChange={onLineChange} onOpenStop={openStop} onOpenRoute={onOpenRoute} onBack={onBack} />
    )
  }

  return (
    <>
      <div className="navbar">
        <span className="navbar-side" />
        <span className="navbar-title" aria-hidden="true">Buscar</span>
        <span className="navbar-side" />
      </div>
      <header className="hero">
        <h1>Buscar</h1>
        <label className="searchbox">
          <Icon d={I.search} size={18} sw={2.4} />
          <input autoFocus={!q} enterKeyHint="search" inputMode="search" autoComplete="off" autoCorrect="off" placeholder="Parada, nombre o línea" value={q} onChange={(e) => setQ(e.target.value)} />
          {q && (
            <button type="button" aria-label="Borrar búsqueda" onClick={() => setQ('')}><Icon d={I.close} size={11} sw={3.2} /></button>
          )}
        </label>
      </header>
      <main>
        {err && <StopsError message={err} onRetry={retry} />}
        {!stops && !err && (
          <>
            <p className="hint-c">Cargando paradas… (solo la primera vez)</p>
            <div className="skeleton tall" />
          </>
        )}
        {stops && !q && recentStops.length > 0 && (
          <section className="recents" aria-labelledby="recents-title">
            <div className="recents-head">
              <h2 id="recents-title">Recientes</h2>
              <button type="button" className="recents-clear" onClick={onClearRecents}>Borrar</button>
            </div>
            {recentStops.map((s) => (
              <StopRow key={s.id} stop={s} fav={isFav(s.id)} onOpen={() => openStop(s)} onToggleFav={() => toggleFav(s)} />
            ))}
          </section>
        )}
        {stops && !q && (
          <div className="empty small">
            <p>Escribe el número de la parada (lo ves en el poste), parte de su nombre o una línea.</p>
          </div>
        )}
        {q && lineResults.length > 0 && (
          <section className="line-results" aria-labelledby="line-results-title">
            <div className="recents-head">
              <h2 id="line-results-title">Líneas</h2>
            </div>
            <div className="line-results-chips">
              {lineResults.map((l) => (
                <button key={l} type="button" id={`line-${l}`} className="line-result" aria-label={`Línea ${l}`} onClick={() => openLine(l)}>
                  <LineChip line={l} />
                </button>
              ))}
            </div>
          </section>
        )}
        {stops && q && !results.length && !lineResults.length && <p className="hint-c">Sin resultados para “{q}”.</p>}
        {results.length > 0 && (
          <section className="stop-results" aria-labelledby={lineResults.length ? 'stop-results-title' : undefined}>
            {lineResults.length > 0 && (
              <div className="recents-head">
                <h2 id="stop-results-title">Paradas</h2>
              </div>
            )}
            {results.map((s) => (
              <StopRow key={s.id} stop={s} fav={isFav(s.id)} onOpen={() => openStop(s)} onToggleFav={() => toggleFav(s)} />
            ))}
          </section>
        )}
      </main>
    </>
  )
}
