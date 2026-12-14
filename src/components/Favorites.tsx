import { useArrivals } from '../hooks/useArrivals'
import type { AuthUser } from '../hooks/useAuth'
import { useLocalStorage } from '../hooks/useLocalStorage'
import { buzz } from '../lib/format'
import type { RouteParams, Stop } from '../lib/types'
import { Avatar } from './AccountSheet'
import { Icon, I } from './Icon'
import { LiveStatus } from './LiveStatus'
import { StopCard } from './StopCard'

// null si las cuentas no están configuradas: entonces no se muestra nada de esto
export interface AccountEntry {
  user: AuthUser | null
  loading: boolean
  onOpen: () => void
}

interface Props {
  favs: Stop[]
  editing: boolean
  setEditing: (v: boolean) => void
  onRemove: (id: string) => void
  onOpenRoute: (r: RouteParams) => void
  goSearch: () => void
  account: AccountEntry | null
}

export function Favorites({ favs, editing, setEditing, onRemove, onOpenRoute, goSearch, account }: Props) {
  const { data, busy, now, refresh } = useArrivals(favs)
  const [nudgeDismissed, setNudgeDismissed] = useLocalStorage('bus.cloudNudge.dismissed', false)
  const showNudge = Boolean(account && !account.loading && !account.user && favs.length > 0 && !nudgeDismissed)

  return (
    <>
      <div className="navbar">
        <span className="navbar-side" />
        <span className="navbar-title" aria-hidden="true">Tus paradas</span>
        <div className="navbar-side end">
          {(favs.length > 0 || account) && (
            <div className="hero-actions">
              {favs.length > 0 && (
                <>
                  <button className={`icon-btn ${busy ? 'spin' : ''}`} aria-label="Actualizar" onClick={() => { buzz(); refresh() }}>
                    <Icon d={I.refresh} size={20} />
                  </button>
                  <button className={`icon-btn ${editing ? 'on' : ''}`} aria-label={editing ? 'Terminar edición' : 'Editar favoritos'} onClick={() => { buzz(); setEditing(!editing) }}>
                    <Icon d={editing ? I.check : I.edit} size={20} />
                  </button>
                </>
              )}
              {account && (
                <button className={`icon-btn account-btn ${account.user ? 'has-user' : ''}`} aria-label={account.user ? `Cuenta de ${account.user.name}` : 'Iniciar sesión'} onClick={() => { buzz(); account.onOpen() }}>
                  {account.user ? <Avatar user={account.user} size={32} /> : <Icon d={I.user} size={20} />}
                </button>
              )}
            </div>
          )}
        </div>
      </div>
      <header className="hero">
        <h1>Tus paradas</h1>
        {favs.length > 0 && <LiveStatus states={favs.map((f) => data[f.id])} busy={busy} now={now} />}
      </header>

      <main>
        {showNudge && account && (
          <div className="cloud-nudge" role="note">
            <button className="cloud-nudge-open" onClick={() => { buzz(); account.onOpen() }}>
              <Icon d={I.cloud} size={20} />
              <span>Guarda tus paradas en la nube</span>
              <Icon d={I.chevron} size={16} />
            </button>
            <button className="cloud-nudge-close" aria-label="Descartar aviso" onClick={() => setNudgeDismissed(true)}>
              <Icon d={I.close} size={16} />
            </button>
          </div>
        )}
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
