import { useMemo, useRef, useState } from 'react'
import { useArrivals } from '../hooks/useArrivals'
import type { AuthUser } from '../hooks/useAuth'
import type { Geolocation } from '../hooks/useGeolocation'
import { useInstallPrompt } from '../hooks/useInstallPrompt'
import { useLocalStorage } from '../hooks/useLocalStorage'
import { useNearFavs } from '../hooks/useNearFavs'
import { contextualOrder, keepOrder, slotAt, SLOT_LABEL, type Highlight, type Ranked } from '../lib/contextual'
import { sortByDistance, sortByName } from '../lib/favOrder'
import { cleanAlias, MAX_ALIAS, SLOTS } from '../lib/favorites'
import type { FavOrder } from '../lib/settings'
import { buzz, fmtDist } from '../lib/format'
import type { Fav, RouteParams, Schedule, Slot, Stop } from '../lib/types'
import { Avatar } from './AccountSheet'
import { AlertPicker } from './AlertPicker'
import { FirstSteps } from './FirstSteps'
import { Icon, I } from './Icon'
import { InstallCard } from './InstallHelp'
import { LineChip } from './LineChip'
import { LiveStatus } from './LiveStatus'
import { ScheduleList } from './ScheduleList'
import { StopCard } from './StopCard'
import type { StopTools } from './StopView'

export type FavPatch = Partial<Pick<Fav, 'alias' | 'onlyLines' | 'slots'>>

// null si las cuentas no están configuradas: entonces no se muestra nada de esto
export interface AccountEntry {
  user: AuthUser | null
  loading: boolean
  onOpen: () => void
}

interface Props {
  favs: Fav[]
  editing: boolean
  setEditing: (v: boolean) => void
  onRemove: (id: string) => void
  onUpdate: (id: string, patch: FavPatch) => void
  onOpenRoute: (r: RouteParams) => void
  goSearch: () => void
  account: AccountEntry | null
  tools: StopTools
  geo: Geolocation
  recents: Stop[]
  isFav: (id: string) => boolean
  toggleFav: (s: Stop) => void
  onOpenStop: (s: Stop) => void
  order: FavOrder
}

export function Favorites({ favs, editing, setEditing, onRemove, onUpdate, onOpenRoute, goSearch, account, tools, geo, recents, isFav, toggleFav, onOpenStop, order }: Props) {
  const { data, busy, now, refresh } = useArrivals(favs)
  const [nudgeDismissed, setNudgeDismissed] = useLocalStorage('bus.cloudNudge.dismissed', false)
  // un solo selector de aviso abierto a la vez; en modo edición no se muestra
  const [picking, setPicking] = useState<string | null>(null)
  // los avisos programados muestran el nombre que el usuario dio a la parada, si es favorita
  const stopLabel = (sc: Schedule) => {
    const fav = favs.find((f) => f.id === sc.stopId)
    return fav?.alias || fav?.name || sc.stopName || `Parada ${sc.stopId}`
  }
  // si tocan a la vez, la invitación a instalar va primero y la de la nube espera a otra visita
  const install = useInstallPrompt()
  const showInstall = !editing && install.shouldOffer(favs.length > 0)
  const showNudge = Boolean(account && !account.loading && !account.user && favs.length > 0 && !nudgeDismissed) && !showInstall && !install.seen

  // Orden de presentación (sin tocar el orden guardado). En el orden propio y en el alfabético se
  // destaca arriba lo cercano y lo de la franja actual; por distancia, la lista entera va de cerca a
  // lejos con la distancia en cada tarjeta y, sin ubicación, cae al alfabético. `now` avanza cada
  // segundo, pero solo se recalcula al cambiar de franja o de posición.
  const { pos, coords } = useNearFavs(favs, geo)
  const slot = slotAt(new Date(now))
  const byDistance = useMemo(() => (order === 'distance' && pos ? sortByDistance(favs, pos, coords) : null), [favs, order, pos, coords])
  const ranked = useMemo(
    (): Ranked[] =>
      byDistance
        ? byDistance.map(({ fav }) => ({ fav }))
        : contextualOrder(order === 'manual' ? favs : sortByName(favs), { now: new Date(now), pos, coords }),
    [favs, slot, pos, coords, order, byDistance],
  )
  const distances = useMemo(() => new Map(byDistance?.flatMap(({ fav, dist }) => (dist === undefined ? [] : [[fav.id, dist] as const]))), [byDistance])
  // con un selector de aviso abierto la lista no se mueve: solo se quitan o añaden tarjetas
  const frozen = useRef<Ranked[]>(ranked)
  const shown = editing ? favs.map((fav): Ranked => ({ fav })) : picking ? keepOrder(frozen.current, ranked) : ranked
  frozen.current = shown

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
        {showInstall && <InstallCard />}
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
        {!editing && favs.length > 1 && order === 'distance' && !pos && <DistanceNote geo={geo} />}
        {!favs.length ? (
          <FirstSteps geo={geo} recents={recents} isFav={isFav} toggleFav={toggleFav} onOpenStop={onOpenStop} goSearch={goSearch} />
        ) : (
          shown.map(({ fav: f, reason }) => {
            const open = !editing && picking === f.id
            const active = tools.alert?.stopId === f.id
            const scheduled = tools.schedules.items.some((s) => s.stopId === f.id)
            const label = f.alias || f.name || `la parada ${f.id}`
            return (
              <StopCard
                key={f.id}
                stop={f}
                alias={f.alias}
                onlyLines={f.onlyLines}
                markAffectedLines={false}
                state={data[f.id]}
                now={now}
                editing={editing}
                onRemove={() => onRemove(f.id)}
                onOpenRoute={onOpenRoute}
                badge={reason ? <HighlightBadge reason={reason} /> : distances.has(f.id) && <span className="card-badge dist">A {fmtDist(distances.get(f.id) ?? NaN)}</span>}
                editor={<FavEditor fav={f} onUpdate={(patch) => onUpdate(f.id, patch)} />}
                actions={
                  <button
                    className={`icon-btn card-bell ${active || open ? 'on' : ''} ${scheduled ? 'has-schedule' : ''}`}
                    aria-label={`Avísame cuando llegue a ${label}${scheduled ? ' (tiene avisos programados)' : ''}`}
                    aria-expanded={open}
                    onClick={() => { buzz(); setPicking(open ? null : f.id) }}
                  >
                    <Icon d={I.bell} size={20} fill={active} />
                    {scheduled && <span className="bell-badge" aria-hidden="true" />}
                  </button>
                }
                panel={open && (
                  <AlertPicker stop={f} live={data[f.id]?.lines} tools={tools} onlyLines={f.onlyLines} onClose={() => setPicking(null)} inCard />
                )}
              />
            )
          })
        )}
        {!editing && tools.schedules.items.length > 0 && (
          <section className="schedules-section" aria-labelledby="schedules-title">
            <h2 id="schedules-title">Avisos programados</h2>
            <ScheduleList items={tools.schedules.items} onRemove={tools.schedules.remove} stopLabel={stopLabel} />
            <p className="muted schedules-hint">Se configuran desde la campana de cada parada. Son de este dispositivo.</p>
          </section>
        )}
      </main>
    </>
  )
}

function HighlightBadge({ reason }: { reason: Highlight }) {
  const text = reason.kind === 'near' ? `Cerca de ti · ${fmtDist(reason.dist)}` : SLOT_LABEL[reason.slot]
  return <span className={`card-badge ${reason.kind}`}>{text}</span>
}

// Orden por distancia sin posición: se ordenan alfabéticamente y se ofrece pedir la ubicación.
function DistanceNote({ geo }: { geo: Geolocation }) {
  const blocked = geo.status === 'denied' || geo.status === 'unsupported'
  return (
    <p className="fav-order-note" role="status">
      <span>
        {geo.status === 'loading'
          ? 'Buscando tu ubicación para ordenarlas por distancia…'
          : blocked
            ? 'Sin permiso de ubicación: ordenadas alfabéticamente.'
            : 'Sin tu ubicación: ordenadas alfabéticamente.'}
      </span>
      {!blocked && geo.status !== 'loading' && (
        <button className="fav-order-locate" onClick={() => { buzz(); void geo.request() }}>
          Usar mi ubicación
        </button>
      )}
    </p>
  )
}

const SLOT_TOGGLE: Record<Slot, string> = { morning: 'Mañana', afternoon: 'Tarde', night: 'Noche' }

/* ---------- Edición de un favorito: nombre propio, líneas a mostrar y franjas en que destacarlo ---------- */
function FavEditor({ fav, onUpdate }: { fav: Fav; onUpdate: (patch: FavPatch) => void }) {
  const [alias, setAlias] = useState(fav.alias ?? '')
  const only = fav.onlyLines ?? []
  // se guarda al salir del campo: así no se sube a la nube una versión por cada tecla
  const commit = () => {
    const next = cleanAlias(alias)
    setAlias(next ?? '')
    if (next !== fav.alias) onUpdate({ alias: next })
  }
  const toggleLine = (line: string) => {
    buzz()
    const next = only.includes(line) ? only.filter((l) => l !== line) : [...only, line]
    onUpdate({ onlyLines: next.length ? next : undefined })
  }
  const slots = fav.slots ?? []
  const toggleSlot = (slot: Slot) => {
    buzz()
    const next = SLOTS.filter((s) => (s === slot ? !slots.includes(s) : slots.includes(s)))
    onUpdate({ slots: next.length ? next : undefined })
  }

  return (
    <div className="fav-edit">
      <label className="fav-alias">
        <span>Nombre</span>
        <input
          type="text"
          value={alias}
          maxLength={MAX_ALIAS}
          placeholder={fav.name || `Parada ${fav.id}`}
          enterKeyHint="done"
          onChange={(e) => setAlias(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }}
        />
      </label>
      {fav.lines.length > 0 && (
        <div className="fav-lines" role="group" aria-label="Líneas a mostrar">
          <span>{only.length ? 'Solo estas líneas' : 'Todas las líneas'}</span>
          {fav.lines.map((line) => {
            const on = only.includes(line)
            return (
              <button key={line} className={`line-toggle ${on ? 'on' : ''}`} aria-pressed={on} aria-label={`Línea ${line}`} onClick={() => toggleLine(line)}>
                <LineChip line={line} small />
              </button>
            )
          })}
        </div>
      )}
      <div className="fav-slots" role="group" aria-label="Destacar arriba">
        <span>Destacar por la</span>
        {SLOTS.map((slot) => {
          const on = slots.includes(slot)
          return (
            <button key={slot} className={`slot-toggle ${on ? 'on' : ''}`} aria-pressed={on} aria-label={`Destacar ${SLOT_LABEL[slot].toLowerCase()}`} onClick={() => toggleSlot(slot)}>
              {SLOT_TOGGLE[slot]}
            </button>
          )
        })}
      </div>
    </div>
  )
}
