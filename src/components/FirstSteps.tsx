import { useEffect, useMemo, useState } from 'react'
import { geoGranted, type Geolocation } from '../hooks/useGeolocation'
import { useStops } from '../hooks/useStops'
import { buzz, fmtDist } from '../lib/format'
import { isFar, nearestStops } from '../lib/logic'
import type { GeoStatus, Stop } from '../lib/types'
import { Icon, I } from './Icon'
import { StopRow, StopsError } from './StopRow'

const NEAR_LIMIT = 5
const MAX_RECENTS_SHOWN = 5

const GEO_PROBLEM: Partial<Record<GeoStatus, [string, string]>> = {
  denied: ['Sin permiso de ubicación', 'Busca tu parada por el número que ves en el poste o por su nombre.'],
  unsupported: ['Ubicación no disponible', 'Este navegador no permite obtenerla: busca tu parada por número o nombre.'],
  error: ['No se pudo obtener tu ubicación', 'Comprueba que el GPS está activado o busca tu parada por número o nombre.'],
}

interface Props {
  geo: Geolocation
  recents: Stop[]
  isFav: (id: string) => boolean
  toggleFav: (s: Stop) => void
  onOpenStop: (s: Stop) => void
  goSearch: () => void
}

/*
 * Favoritos vacío: en lugar de mandar a Buscar, propone las paradas más cercanas y las consultadas
 * hace poco, cada una con su estrella. La ubicación solo se pide al pulsar el botón, salvo que el
 * permiso ya estuviera concedido (o la app ya tenga una posición de antes).
 */
export function FirstSteps({ geo, recents, isFav, toggleFav, onOpenStop, goSearch }: Props) {
  const { pos, status, request } = geo
  const [wanted, setWanted] = useState(false)

  useEffect(() => {
    let alive = true
    void geoGranted().then((ok) => {
      if (!alive || !ok) return
      setWanted(true)
      void request()
    })
    return () => { alive = false }
  }, [request])

  const active = wanted || pos !== null
  const { stops, err, retry } = useStops(active)
  const nearest = useMemo(() => (stops && pos ? nearestStops(stops, pos, NEAR_LIMIT) : []), [stops, pos])
  const far = isFar(nearest)
  const problem = !pos ? GEO_PROBLEM[status] : undefined
  const locating = active && !pos && !problem

  // una parada no se repite en las dos listas (además, cada fila lleva un id único)
  const nearIds = new Set(far ? [] : nearest.map((s) => s.id))
  // con el listado cargado, las recientes recuperan sus coordenadas (para el mapa de la parada)
  const byId = useMemo(() => new Map((stops ?? []).map((s) => [s.id, s])), [stops])
  const recentShown = recents
    .filter((s) => !nearIds.has(s.id))
    .slice(0, MAX_RECENTS_SHOWN)
    .map((s) => byId.get(s.id) || s)

  const locate = () => {
    buzz()
    setWanted(true)
    void request()
  }

  return (
    <>
      <div className="empty first-steps">
        <h2>Aún no tienes favoritos</h2>
        <p>Guarda con la estrella las paradas que usas y verás aquí cuándo llega tu bus.</p>
        <div className="first-steps-actions">
          {!active && (
            <button className="primary" onClick={locate}>
              <Icon d={I.locate} size={20} /> Usar mi ubicación
            </button>
          )}
          <button className={active ? 'primary' : 'first-steps-alt'} onClick={goSearch}>
            <Icon d={I.search} size={20} /> Buscar parada
          </button>
        </div>
      </div>

      {locating && (
        <>
          <p className="hint-c" role="status">Buscando tu ubicación…</p>
          <div className="skeleton tall" />
        </>
      )}
      {problem && (
        <div className="geo-note" role="status">
          <strong>{problem[0]}</strong>
          <p>{problem[1]}</p>
          {status === 'error' && <button type="button" className="retry" onClick={locate}>Reintentar</button>}
        </div>
      )}
      {pos && !stops && (err ? <StopsError message={err} onRetry={retry} /> : (
        <>
          <p className="hint-c" role="status">Cargando paradas… (solo la primera vez)</p>
          <div className="skeleton tall" />
        </>
      ))}
      {far && (
        <div className="geo-note" role="status">
          <strong>Estás lejos de Madrid</strong>
          <p>La parada de la EMT más cercana está a {fmtDist(nearest[0].dist)}. Busca tu parada por número o nombre.</p>
        </div>
      )}
      {!far && nearest.length > 0 && (
        <section className="recents" aria-labelledby="first-near-title">
          <div className="recents-head">
            <h2 id="first-near-title">Cerca de ti</h2>
          </div>
          {nearest.map((s) => (
            <StopRow key={s.id} stop={s} distance={s.dist} fav={isFav(s.id)} onOpen={() => onOpenStop(s)} onToggleFav={() => toggleFav(s)} />
          ))}
        </section>
      )}

      {recentShown.length > 0 && (
        <section className="recents" aria-labelledby="first-recents-title">
          <div className="recents-head">
            <h2 id="first-recents-title">Consultadas hace poco</h2>
          </div>
          {recentShown.map((s) => (
            <StopRow key={s.id} stop={s} fav={isFav(s.id)} onOpen={() => onOpenStop(s)} onToggleFav={() => toggleFav(s)} />
          ))}
        </section>
      )}
    </>
  )
}
