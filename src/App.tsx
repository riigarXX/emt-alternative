import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AccountSheet } from './components/AccountSheet'
import { Favorites, type FavPatch } from './components/Favorites'
import { Go, type TripMemory, type TripRequest } from './components/Go'
import { Icon, I } from './components/Icon'
import { Nearby, type NearbyMode } from './components/Nearby'
import { Countdown } from './components/Countdown'
import { RouteSheet } from './components/RouteSheet'
import { Search } from './components/Search'
import { SettingsSheet } from './components/SettingsSheet'
import { StopView, type ScheduleTools, type StopTools } from './components/StopView'
import { useArrivalAlert, type AlertOutcome } from './hooks/useArrivalAlert'
import { useAuth } from './hooks/useAuth'
import { readStack, useBackStack } from './hooks/useBackStack'
import { useFavoritesSync } from './hooks/useFavoritesSync'
import { useGeolocation } from './hooks/useGeolocation'
import { useLocalStorage } from './hooks/useLocalStorage'
import { useSchedules } from './hooks/useSchedules'
import { useSettings } from './hooks/useSettings'
import { askNotificationPermission, isStopId, parseAlert } from './lib/alerts'
import { getStops } from './lib/api'
import { buzz } from './lib/format'
import { cleanLaunchParams, readLaunch, shareStop } from './lib/launch'
import { cancelPushAlert, registerPushAlert, takeFiredMark } from './lib/push'
import { addRecent, parseRecents } from './lib/recents'
import { formatSchedule } from './lib/schedules'
import type { Settings } from './lib/settings'
import type { ArrivalAlert, Fav, Layer, LineParams, MapMemory, RouteParams, Stop, Tab } from './lib/types'

type RouteLayer = Extract<Layer, { type: 'route' }>
type LineLayer = Extract<Layer, { type: 'line' }>
type CountdownLayer = Extract<Layer, { type: 'countdown' }>

interface Toast {
  msg: string
  undo?: () => void
}

export default function App() {
  const [favs, setFavs] = useLocalStorage<Fav[]>('bus.favs', [])
  const [launch] = useState(readLaunch)
  // una parada enlazada se abre en Buscar, que es donde se pinta la vista de parada
  const [tab, setTab] = useState<Tab>(() => (launch.stop ? 'search' : launch.tab || readStack()[0]?.tab || 'favs'))
  const [editing, setEditing] = useState(false)
  const [toast, setToast] = useState<Toast | null>(null)
  const toastTimer = useRef<ReturnType<typeof setTimeout>>()
  const [mapMode, setMapMode] = useState<NearbyMode>('map')
  const mapMemory = useRef<MapMemory>({}).current
  const tripMemory = useRef<TripMemory>({ origin: { kind: 'me' }, dest: null }).current
  const [tripRequest, setTripRequest] = useState<TripRequest | null>(null)
  const geo = useGeolocation()
  const nav = useBackStack((stack) => { if (stack.length) setTab(stack[0].tab) })
  const auth = useAuth()
  const sync = useFavoritesSync(auth.user?.id ?? null, favs, setFavs)
  // ajustes de la cuenta: sin sesión, valores por defecto y sin menú
  const prefs = useSettings(auth.user?.id ?? null, auth.loading)
  const { settings } = prefs
  const updateSettings = (patch: Partial<Settings>) => {
    // se pide la ubicación dentro del toque: fuera de un gesto el navegador puede ignorarlo
    if (patch.favOrder === 'distance') void geo.request()
    prefs.update(patch)
  }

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
  // parada y línea son pantallas completas: se ve la última abierta (una parada abierta desde una línea)
  const screen = layers.filter((l) => l.type === 'stop' || l.type === 'line').at(-1)
  const openStop = screen?.type === 'stop' ? screen.stop : undefined
  const openLine = layers.find((l): l is LineLayer => l.type === 'line')
  const peek = layers.find((l) => l.type === 'peek')?.stop
  const route = layers.find((l): l is RouteLayer => l.type === 'route')
  const countdown = layers.find((l): l is CountdownLayer => l.type === 'countdown')
  const accountOpen = auth.enabled && layers.some((l) => l.type === 'account')
  const settingsOpen = auth.enabled && auth.user !== null && layers.some((l) => l.type === 'settings')

  // Toda parada que se abre (Buscar, Mapa o un enlace) pasa a recientes; se guarda tal como se abrió.
  const [storedRecents, setRecents] = useLocalStorage<Stop[]>('bus.recents', [])
  const recents = useMemo(() => parseRecents(storedRecents), [storedRecents])
  useEffect(() => {
    if (openStop) setRecents((r) => addRecent(parseRecents(r), openStop))
  }, [openStop?.id])

  const pushStop = (stop: Stop) => nav.push({ type: 'stop', tab, stop })
  const pushRoute = (r: RouteParams) => nav.push({ type: 'route', tab, ...r })
  const pushCountdown = (r: RouteParams) => nav.push({ type: 'countdown', tab, ...r })
  const pushLine = (line: string) => nav.push({ type: 'line', tab, line, dir: 1, view: 'list' })
  // sentido y modo se guardan en la propia capa (sin apilar historial) para que sobrevivan a recargas
  const updateLine = (patch: Partial<Pick<LineParams, 'dir' | 'view'>>) => {
    const top = nav.stack.at(-1)
    if (top?.type === 'line') nav.replaceTop({ ...top, ...patch })
  }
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
  const updateFav = (id: string, patch: FavPatch) => setFavs((fs) => fs.map((f) => (f.id === id ? { ...f, ...patch } : f)))

  /* ---------- abrir una parada por número (enlace compartido o notificación) ---------- */
  const favsRef = useRef(favs)
  favsRef.current = favs
  const openStopById = async (id: string) => {
    const stack = readStack()
    const top = stack[stack.length - 1]
    if (top?.type === 'stop' && top.stop.id === id) return
    let stop: Stop | undefined = favsRef.current.find((f) => f.id === id)
    if (!stop) {
      const list = await getStops().catch(() => null)
      stop = list ? list.find((s) => s.id === id) : { id, name: `Parada ${id}`, lines: [] } // sin listado se abre igual
    }
    if (!stop) {
      showToast({ msg: `No existe la parada ${id}` })
      return
    }
    setTab('search')
    nav.push({ type: 'stop', tab: 'search', stop })
  }
  const openStopRef = useRef(openStopById)
  openStopRef.current = openStopById

  useEffect(() => {
    cleanLaunchParams()
    if (launch.stop) void openStopRef.current(launch.stop)
  }, [launch])

  // al pulsar la notificación con la app ya abierta, el service worker pide abrir la parada
  useEffect(() => {
    const sw = navigator.serviceWorker
    if (!sw) return
    const onMessage = (e: MessageEvent) => {
      const d = e.data as { type?: unknown; stop?: unknown } | null
      if (d?.type === 'open-stop' && isStopId(d.stop)) void openStopRef.current(d.stop)
    }
    sw.addEventListener('message', onMessage)
    sw.startMessages()
    return () => sw.removeEventListener('message', onMessage)
  }, [])

  /* ---------- aviso de llegada ---------- */
  const [storedAlert, setStoredAlert] = useLocalStorage<ArrivalAlert | null>('bus.alert', null)
  const alert = useMemo(() => parseAlert(storedAlert), [storedAlert])
  const alertRef = useRef(alert)
  alertRef.current = alert
  useArrivalAlert(alert, (o: AlertOutcome) => {
    setStoredAlert(null)
    cancelPushAlert()
    showToast({ msg: o.type === 'fired' ? o.message : `El aviso de la línea ${o.alert.line} ha caducado` })
  })

  // Aviso entregado por Web Push: el service worker deja una marca y, si la app está abierta, avisa.
  // Con la app cerrada, la marca se lee al volver a abrirla para no repetir el aviso.
  useEffect(() => {
    const check = async () => {
      const mark = await takeFiredMark()
      const a = alertRef.current
      if (!mark || !a || mark.stop !== a.stopId || mark.line !== a.line || mark.t < a.at) return
      setStoredAlert((cur) => (parseAlert(cur)?.at === a.at ? null : cur))
      showToast({ msg: mark.title || `El ${a.line} está llegando` })
    }
    const onVisible = () => { if (document.visibilityState === 'visible') void check() }
    const onMessage = (e: MessageEvent) => {
      if ((e.data as { type?: unknown } | null)?.type === 'alert-fired') void check()
    }
    void check()
    document.addEventListener('visibilitychange', onVisible)
    navigator.serviceWorker?.addEventListener('message', onMessage)
    return () => {
      document.removeEventListener('visibilitychange', onVisible)
      navigator.serviceWorker?.removeEventListener('message', onMessage)
    }
  }, [])

  const setAlertFor = (stop: Stop, line: string, minutes: number) => {
    buzz()
    // se pide el permiso aquí, dentro del toque: fuera de un gesto el navegador lo ignora
    const permission = askNotificationPermission()
    const next: ArrivalAlert = { stopId: stop.id, stopName: stop.name, line, minutes, at: Date.now() }
    setStoredAlert(next)
    void permission.then(async (p) => {
      if (alertRef.current?.at !== next.at) return // ya saltó o se canceló
      if (p !== 'granted') {
        cancelPushAlert() // el aviso anterior de este dispositivo ya no vale
        showToast({ msg: `Te avisaré cuando el ${line} esté a ${minutes} min (solo con la app abierta)` })
        return
      }
      showToast({ msg: `Te avisaré cuando el ${line} esté a ${minutes} min` })
      const background = await registerPushAlert(next)
      // si entretanto se canceló o se puso otro, las operaciones en cola posteriores ya mandan
      if (alertRef.current?.at !== next.at) return
      // sin registro, el servidor podría conservar el aviso anterior de este dispositivo
      if (!background) return cancelPushAlert()
      setStoredAlert((cur) => (parseAlert(cur)?.at === next.at ? { ...next, push: true } : cur))
    })
  }
  const cancelAlert = () => {
    buzz()
    cancelPushAlert()
    setStoredAlert(null)
    showToast({ msg: 'Aviso cancelado' })
  }

  /* ---------- avisos programados (solo por push, ver hooks/useSchedules.ts) ---------- */
  const scheduleState = useSchedules()
  const schedules: ScheduleTools = {
    items: scheduleState.items,
    save: (input) =>
      scheduleState.save(input).then(() => showToast({ msg: `Aviso programado: ${input.line} · ${formatSchedule(input)}` })),
    remove: (s) => {
      scheduleState.remove(s.id).then(
        () => showToast({ msg: `Aviso programado de la línea ${s.line} borrado` }),
        () => showToast({ msg: 'No se pudo borrar el aviso programado' }),
      )
    },
  }

  const share = async (stop: Stop) => {
    const res = await shareStop(stop)
    if (res === 'copied') showToast({ msg: 'Enlace copiado' })
    else if (res === 'failed') showToast({ msg: 'No se pudo compartir el enlace' })
  }

  // "Cómo llegar aquí": la parada pasa a ser el destino de la pestaña Ir
  const directions = (stop: Stop) => {
    goTab('go')
    setTripRequest((r) => ({ stop, n: (r?.n ?? 0) + 1 }))
  }

  const tools: StopTools = { alert, setAlert: setAlertFor, cancelAlert, schedules, share, directions }

  return (
    <div className="app">
      {tab === 'favs' && openStop && (
        <StopView stop={openStop} fav={isFav(openStop.id)} onToggleFav={() => toggleFav(openStop)} onBack={nav.back} onOpenRoute={pushRoute} tools={tools} />
      )}
      {tab === 'favs' && !openStop && (
        <Favorites
          favs={favs}
          editing={editing}
          setEditing={setEditing}
          onRemove={removeFav}
          onUpdate={updateFav}
          onOpenRoute={pushRoute}
          goSearch={() => goTab('search')}
          account={auth.enabled ? { user: auth.user, loading: auth.loading, onOpen: () => nav.push({ type: 'account', tab }) } : null}
          tools={tools}
          geo={geo}
          recents={recents}
          isFav={isFav}
          toggleFav={toggleFav}
          onOpenStop={pushStop}
          order={settings.favOrder}
        />
      )}
      {tab === 'search' && (
        <Search
          open={openStop}
          onOpen={pushStop}
          line={openLine}
          onOpenLine={pushLine}
          onLineChange={updateLine}
          userPos={geo.pos}
          recents={recents}
          onClearRecents={() => { buzz(); setRecents([]) }}
          onBack={nav.back}
          isFav={isFav}
          toggleFav={toggleFav}
          onOpenRoute={pushRoute}
          tools={tools}
        />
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
          tools={tools}
        />
      )}
      {tab === 'go' && (
        <Go
          open={openStop}
          onOpenStop={pushStop}
          onBack={nav.back}
          geo={geo}
          memory={tripMemory}
          request={tripRequest}
          isFav={isFav}
          toggleFav={toggleFav}
          onOpenRoute={pushRoute}
          tools={tools}
        />
      )}

      {alert && (
        <div className="alert-banner">
          <button className="alert-banner-open" onClick={() => { buzz(); void openStopById(alert.stopId) }}>
            <Icon d={I.bell} size={18} />
            <span>
              Aviso: <b>{alert.line}</b> a {alert.minutes} min o menos · {alert.stopName || `Parada ${alert.stopId}`}
            </span>
          </button>
          <button className="alert-banner-close" aria-label="Cancelar aviso" onClick={cancelAlert}>
            <Icon d={I.close} size={16} />
          </button>
        </div>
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
        <button className={tab === 'go' ? 'on' : ''} onClick={() => goTab('go')}>
          <Icon d={I.route} size={22} />
          <span>Ir</span>
        </button>
      </nav>

      {route && <RouteSheet {...route} onClose={nav.back} onCountdown={pushCountdown} covered={Boolean(countdown)} flatBus={settings.bus === 'flat'} />}
      {countdown && <Countdown {...countdown} onClose={nav.back} />}
      {accountOpen && <AccountSheet auth={auth} sync={sync} onClose={nav.back} onSettings={() => nav.push({ type: 'settings', tab })} />}
      {settingsOpen && <SettingsSheet settings={settings} status={prefs.status} onChange={updateSettings} onClose={nav.back} />}
    </div>
  )
}
