import { useArrivals } from '../hooks/useArrivals'
import { buzz } from '../lib/format'
import type { RouteParams, Stop } from '../lib/types'
import { Icon, I } from './Icon'
import { LiveStatus } from './LiveStatus'
import { StopCard } from './StopCard'

interface Props {
  favs: Stop[]
  editing: boolean
  setEditing: (v: boolean) => void
  onRemove: (id: string) => void
  onOpenRoute: (r: RouteParams) => void
  goSearch: () => void
}

export function Favorites({ favs, editing, setEditing, onRemove, onOpenRoute, goSearch }: Props) {
  const { data, busy, now, refresh } = useArrivals(favs)

  return (
    <>
      <header className="hero">
        <div className="hero-row">
          <div>
            <h1>Tus paradas</h1>
          </div>
          {favs.length > 0 && (
            <div className="hero-actions">
              <button className={`icon-btn ${busy ? 'spin' : ''}`} aria-label="Actualizar" onClick={() => { buzz(); refresh() }}>
                <Icon d={I.refresh} size={20} />
              </button>
              <button className={`icon-btn ${editing ? 'on' : ''}`} aria-label={editing ? 'Terminar edición' : 'Editar favoritos'} onClick={() => { buzz(); setEditing(!editing) }}>
                <Icon d={editing ? I.check : I.edit} size={20} />
              </button>
            </div>
          )}
        </div>
        {favs.length > 0 && <LiveStatus states={favs.map((f) => data[f.id])} busy={busy} now={now} />}
      </header>

      <main>
        {!favs.length ? (
          <div className="empty">
            <h2>Aún no tienes favoritos</h2>
            <p>Busca una parada por número o nombre y pulsa la estrella para ver aquí cuándo llega tu bus.</p>
            <button className="primary" onClick={goSearch}><Icon d={I.search} size={20} /> Buscar parada</button>
          </div>
        ) : (
          favs.map((f) => (
            <StopCard key={f.id} stop={f} state={data[f.id]} now={now} editing={editing} onRemove={() => onRemove(f.id)} onOpenRoute={onOpenRoute} />
          ))
        )}
      </main>
    </>
  )
}
