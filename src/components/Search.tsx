import { useMemo, useState } from 'react'
import { useStopReturn } from '../hooks/useStopReturn'
import { useStops } from '../hooks/useStops'
import { searchStops } from '../lib/api'
import type { RouteParams, Stop } from '../lib/types'
import { Icon, I } from './Icon'
import { StopRow, StopsError } from './StopRow'
import { StopView, type StopTools } from './StopView'

interface Props {
  open: Stop | undefined
  onOpen: (s: Stop) => void
  recents: Stop[]
  onClearRecents: () => void
  onBack: () => void
  isFav: (id: string) => boolean
  toggleFav: (s: Stop) => void
  onOpenRoute: (r: RouteParams) => void
  tools: StopTools
}

/* ---------- Buscador ---------- */
export function Search({ open, onOpen, recents, onClearRecents, onBack, isFav, toggleFav, onOpenRoute, tools }: Props) {
  const [q, setQ] = useState('')
  const { stops, err, retry } = useStops()
  const results = useMemo(() => (stops ? searchStops(stops, q) : []), [stops, q])
  const byId = useMemo(() => new Map((stops || []).map((s) => [s.id, s])), [stops])
  // con el listado a mano se pintan el nombre y las líneas de hoy, no los guardados al abrirla
  const recentStops = useMemo(() => recents.map((r) => byId.get(r.id) || r), [recents, byId])
  const openStop = useStopReturn(open, onOpen)

  if (open) {
    return <StopView stop={open} fav={isFav(open.id)} onToggleFav={() => toggleFav(open)} onBack={onBack} onOpenRoute={onOpenRoute} tools={tools} />
  }

  return (
    <>
      <div className="navbar">
        <span className="navbar-side" />
        <span className="navbar-title" aria-hidden="true">Buscar</span>
        <span className="navbar-side" />
      </div>
      <header className="hero">
        <h1>Buscar parada</h1>
        <label className="searchbox">
          <Icon d={I.search} size={18} sw={2.4} />
          <input autoFocus={!q} enterKeyHint="search" inputMode="search" autoComplete="off" autoCorrect="off" placeholder="Nº de parada o nombre" value={q} onChange={(e) => setQ(e.target.value)} />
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
            <p>Escribe el número de la parada (lo ves en el poste) o parte de su nombre.</p>
          </div>
        )}
        {stops && q && !results.length && <p className="hint-c">Sin resultados para “{q}”.</p>}
        {results.map((s) => (
          <StopRow key={s.id} stop={s} fav={isFav(s.id)} onOpen={() => openStop(s)} onToggleFav={() => toggleFav(s)} />
        ))}
      </main>
    </>
  )
}
