import { useCallback, useEffect, useRef, useState } from 'react'
import { AccountSheet } from './components/AccountSheet'
import { Favorites } from './components/Favorites'
import { Icon, I } from './components/Icon'
import { Nearby, type NearbyMode } from './components/Nearby'
import { RouteSheet } from './components/RouteSheet'
import { Search } from './components/Search'
import { useAuth } from './hooks/useAuth'
import { readStack, useBackStack } from './hooks/useBackStack'
import { useFavoritesSync } from './hooks/useFavoritesSync'
import { useGeolocation } from './hooks/useGeolocation'
import { useLocalStorage } from './hooks/useLocalStorage'
import { getStops } from './lib/api'
import { buzz } from './lib/format'
import type { Layer, MapMemory, RouteParams, Stop, Tab } from './lib/types'

type RouteLayer = Extract<Layer, { type: 'route' }>

interface Toast {
  msg: string
  undo?: () => void
}

export default function App() {
  const [favs, setFavs] = useLocalStorage<Stop[]>('bus.favs', [])
  const [tab, setTab] = useState<Tab>(() => readStack()[0]?.tab || 'favs')
  const [editing, setEditing] = useState(false)
  const [toast, setToast] = useState<Toast | null>(null)
  const toastTimer = useRef<ReturnType<typeof setTimeout>>()
  const [mapMode, setMapMode] = useState<NearbyMode>('map')
  const mapMemory = useRef<MapMemory>({}).current
  const geo = useGeolocation()
  const nav = useBackStack((stack) => { if (stack.length) setTab(stack[0].tab) })
  const auth = useAuth()
  const sync = useFavoritesSync(auth.user?.id ?? null, favs, setFavs)

  // favoritos guardados con códigos internos ("068/1"): sus líneas se rehacen con el listado
  const outdatedFavs = favs.some((f) => f.lines?.some((l) => l.includes('/')))
  useEffect(() => {
    if (!outdatedFavs) return
    getStops()
      .then((stops) => {
        const lines = new Map(stops.map((s) => [s.id, s.lines]))
        setFavs((fs) => fs.map((f) => ({ ...f, lines: lines.get(f.id) || [] })))
      })
      .catch(() => {}) // se reintenta en el próximo arranque
  }, [outdatedFavs])

  // mientras se deshace el historial tras cambiar de pestaña, lo de la anterior no se pinta
  const layers = nav.stack.filter((l) => l.tab === tab)
  const openStop = layers.find((l) => l.type === 'stop')?.stop
  const peek = layers.find((l) => l.type === 'peek')?.stop
  const route = layers.find((l): l is RouteLayer => l.type === 'route')
  const accountOpen = auth.enabled && layers.some((l) => l.type === 'account')
  const pushStop = (stop: Stop) => nav.push({ type: 'stop', tab, stop })
  const pushRoute = (r: RouteParams) => nav.push({ type: 'route', tab, ...r })
  // tocar otra parada cambia la tarjeta abierta sin apilar historial; tocar el mapa la cierra
  const selectOnMap = (stop: Stop | null) => {
    if (!stop) {
      if (peek) nav.back()
      return
    }
    buzz()
    const layer = { type: 'peek', tab, stop } as const
    if (peek) nav.replaceTop(layer)
    else nav.push(layer)
  }
  const goTab = (t: Tab) => {
    buzz()
    nav.clear()
    setTab(t)
  }

  const showToast = (t: Toast) => {
    setToast(t)
    clearTimeout(toastTimer.current)
    toastTimer.current = setTimeout(() => setToast(null), 4200)
  }
  const isFav = useCallback((id: string) => favs.some((f) => f.id === id), [favs])

  const toggleFav = (s: Stop) => {
    buzz()
    if (isFav(s.id)) {
      removeFav(s.id)
    } else {
      setFavs((fs) => [...fs, { id: s.id, name: s.name, lines: s.lines || [] }])
      showToast({ msg: 'Añadida a favoritos' })
    }
  }
  const removeFav = (id: string) => {
    const idx = favs.findIndex((f) => f.id === id)
    const item = favs[idx]
    if (!item) return
    buzz(20)
    setFavs((fs) => fs.filter((f) => f.id !== id))
    showToast({
      msg: 'Parada eliminada',
      undo: () => {
        setFavs((fs) => (fs.some((f) => f.id === id) ? fs : [...fs.slice(0, idx), item, ...fs.slice(idx)]))
        setToast(null)
      },
    })
  }

  return (
    <div className="app">
      {tab === 'favs' && (
        <Favorites
          favs={favs}
          editing={editing}
          setEditing={setEditing}
          onRemove={removeFav}
          onOpenRoute={pushRoute}
          goSearch={() => goTab('search')}
          account={auth.enabled ? { user: auth.user, loading: auth.loading, onOpen: () => nav.push({ type: 'account', tab }) } : null}
        />
      )}
      {tab === 'search' && (
        <Search open={openStop} onOpen={pushStop} onBack={nav.back} isFav={isFav} toggleFav={toggleFav} onOpenRoute={pushRoute} />
      )}
      {tab === 'map' && (
        <Nearby
          geo={geo}
          mode={mapMode}
          setMode={(m) => { buzz(); nav.clear(); setMapMode(m) }}
          mapMemory={mapMemory}
          open={openStop}
          peek={peek}
          onSelect={selectOnMap}
          onOpen={pushStop}
          onBack={nav.back}
          isFav={isFav}
          toggleFav={toggleFav}
          onOpenRoute={pushRoute}
        />
      )}

      {toast && (
        <div className="toast" role="status">
          <span>{toast.msg}</span>
          {toast.undo && <button onClick={toast.undo}>Deshacer</button>}
        </div>
      )}

      <nav className="tabs">
        <button className={tab === 'favs' ? 'on' : ''} onClick={() => goTab('favs')}>
          <Icon d={I.star} fill={tab === 'favs'} size={22} />
          <span>Favoritos</span>
          {favs.length > 0 && <b>{favs.length}</b>}
        </button>
        <button className={tab === 'search' ? 'on' : ''} onClick={() => goTab('search')}>
          <Icon d={I.search} size={22} />
          <span>Buscar</span>
        </button>
        <button className={tab === 'map' ? 'on' : ''} onClick={() => goTab('map')}>
          <Icon d={I.map} size={22} />
          <span>Mapa</span>
        </button>
      </nav>

      {route && <RouteSheet {...route} onClose={nav.back} />}
      {accountOpen && <AccountSheet auth={auth} sync={sync} onClose={nav.back} />}
    </div>
  )
}
