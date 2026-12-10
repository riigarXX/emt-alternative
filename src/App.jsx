import { Component, lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { getArrivals, getRoute, getStops, haversine, searchStops } from './api.js'
import { isFar, liveEta, MAX_EXTRAPOLATE_MS, nearestStops, NO_ETA } from './logic.js'

const StopMap = lazy(() => import('./StopMap.jsx'))

const REFRESH_MS = 20000
const MAX_BAR_SEC = 20 * 60
const GEO_OPTIONS = { enableHighAccuracy: true, timeout: 12000, maximumAge: 15000 }

/* ---------- hooks ---------- */
function useLocalStorage(key, initial) {
  const [v, setV] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem(key)) ?? initial
    } catch {
      return initial
    }
  })
  useEffect(() => localStorage.setItem(key, JSON.stringify(v)), [key, v])
  return [v, setV]
}

const subscribeVisibility = (cb) => {
  document.addEventListener('visibilitychange', cb)
  return () => document.removeEventListener('visibilitychange', cb)
}
const useVisible = () => useSyncExternalStore(subscribeVisibility, () => document.visibilityState !== 'hidden')

// Pantallas superpuestas (tarjeta del mapa, parada, recorrido). Cada una es una entrada del
// historial y la pila vive en history.state, así que "atrás" las cierra en orden y los botones
// de cerrar pasan por el mismo camino sin dejar entradas fantasma.
const readStack = () => window.history.state?.stack || []

function useBackStack(onNavigate) {
  const [stack, setStack] = useState(readStack)
  const leaving = useRef(false) // hay un history.go() en vuelo: evita retroceder dos veces
  const navigated = useRef(onNavigate)
  navigated.current = onNavigate

  useEffect(() => {
    window.history.scrollRestoration = 'manual'
    const onPop = () => {
      leaving.current = false
      const next = readStack()
      setStack(next)
      navigated.current(next)
    }
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])

  const actions = useMemo(() => {
    const write = (method, next) => {
      window.history[method]({ stack: next }, '')
      setStack(next)
    }
    const back = (n = 1) => {
      const steps = Math.min(n, readStack().length)
      if (!steps || leaving.current) return
      leaving.current = true
      window.history.go(-steps)
    }
    return {
      push: (layer) => !leaving.current && write('pushState', [...readStack(), layer]),
      replaceTop: (layer) => !leaving.current && write('replaceState', [...readStack().slice(0, -1), layer]),
      back: () => back(1),
      clear: () => back(Infinity),
    }
  }, [])

  return { stack, ...actions }
}

// La ubicación solo se pide cuando alguien llama a request().
function useGeolocation() {
  const [geo, setGeo] = useState({ status: 'idle', pos: null })
  const latest = useRef(0)

  const request = useCallback(
    () =>
      new Promise((resolve) => {
        if (!navigator.geolocation || !window.isSecureContext) {
          setGeo({ status: 'unsupported', pos: null })
          return resolve(null)
        }
        const n = ++latest.current
        setGeo((g) => ({ ...g, status: 'loading' }))
        navigator.geolocation.getCurrentPosition(
          ({ coords }) => {
            if (n !== latest.current) return resolve(null)
            const pos = { lat: coords.latitude, lon: coords.longitude, accuracy: coords.accuracy }
            setGeo({ status: 'ok', pos })
            resolve(pos)
          },
          (e) => {
            if (n !== latest.current) return resolve(null)
            const denied = e.code === 1
            // si falla un refresco se conserva la última posición; si se retira el permiso, no
            setGeo((g) => ({ status: denied ? 'denied' : 'error', pos: denied ? null : g.pos }))
            resolve(null)
          },
          GEO_OPTIONS
        )
      }),
    []
  )

  return { ...geo, request }
}

function useStops() {
  const [stops, setStops] = useState(null)
  const [err, setErr] = useState('')
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let alive = true
    setErr('')
    getStops().then((s) => alive && setStops(s)).catch((e) => alive && setErr(e.message))
    return () => { alive = false }
  }, [attempt])

  return { stops, err, retry: () => setAttempt((a) => a + 1) }
}

// Al abrir una parada desde una lista y volver, se recupera la posición y el foco.
function useStopReturn(open, onOpen) {
  const returnTo = useRef(null)
  const openId = open?.id

  useLayoutEffect(() => {
    if (openId) {
      window.scrollTo(0, 0)
      return
    }
    if (!returnTo.current) return
    const { id, y } = returnTo.current
    returnTo.current = null
    window.scrollTo(0, y)
    document.getElementById(`result-${id}`)?.focus({ preventScroll: true })
  }, [openId])

  return (s) => {
    buzz()
    returnTo.current = { id: s.id, y: window.scrollY }
    onOpen(s)
  }
}

// Tiempos en vivo de varias paradas: { [id]: { lines, t, error } }. Si un refresco falla
// se conservan los últimos datos buenos (y su hora `t`) junto al error.
function useArrivals(stops) {
  const [data, setData] = useState({})
  const [busy, setBusy] = useState(false)
  const [now, setNow] = useState(Date.now())
  const latest = useRef({})
  const ids = stops.map((s) => s.id).join(',')

  const refresh = useCallback(async () => {
    setBusy(true)
    await Promise.all(
      (ids ? ids.split(',') : []).map(async (id) => {
        // si mientras tanto se lanzó otra petición para esta parada, esta respuesta ya no vale
        const n = (latest.current[id] = (latest.current[id] || 0) + 1)
        try {
          const lines = await getArrivals(id)
          if (latest.current[id] === n) setData((d) => ({ ...d, [id]: { lines, t: Date.now() } }))
        } catch (e) {
          if (latest.current[id] === n) setData((d) => ({ ...d, [id]: { ...d[id], error: e.message } }))
        }
      })
    )
    setBusy(false)
  }, [ids])

  // En segundo plano no hay peticiones ni reloj; al volver se actualiza al instante.
  const visible = useVisible()

  useEffect(() => {
    if (!visible) return
    refresh()
    const t = setInterval(refresh, REFRESH_MS)
    return () => clearInterval(t)
  }, [refresh, visible])

  useEffect(() => {
    if (!visible) return
    setNow(Date.now())
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [visible])

  return { data, busy, now, refresh }
}

const buzz = (ms = 12) => navigator.vibrate?.(ms)

/* ---------- formato ---------- */
function fmtEta(sec) {
  if (!Number.isFinite(sec) || sec >= NO_ETA) return { num: '—', unit: '', cls: 'none' }
  if (sec <= 30) return { num: 'Ahora', unit: '', cls: 'now' }
  const m = Math.round(sec / 60)
  if (m < 1) return { num: '<1', unit: 'min', cls: 'soon' }
  if (m > 45) return { num: '+45', unit: 'min', cls: '' }
  return { num: String(m), unit: 'min', cls: m <= 3 ? 'soon' : '' }
}
const fmtDist = (m) => (!Number.isFinite(m) ? '' : m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${Math.round(m)} m`)
const lineKind = (l) => (/^N/i.test(l) ? 'night' : /^(SE|E|C|F|G|U)/i.test(l) && /[A-Za-z]/.test(l) ? 'special' : 'day')
const LineChip = ({ line, small }) => <span className={`chip ${lineKind(line)} ${small ? 'sm' : ''}`}>{line}</span>
const ago = (t, now) => {
  const s = Math.max(0, Math.round((now - t) / 1000))
  return s < 5 ? 'ahora mismo' : s < 60 ? `hace ${s} s` : `hace ${Math.round(s / 60)} min`
}

/* ---------- iconos ---------- */
const Icon = ({ d, size = 22, fill, sw = 2 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill={fill ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={d} />
  </svg>
)
const I = {
  search: 'M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16zM21 21l-4.3-4.3',
  star: 'M12 2l3.1 6.3 6.9 1-5 4.9 1.2 6.8L12 17.8 5.8 21l1.2-6.8-5-4.9 6.9-1z',
  trash: 'M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6M10 11v6M14 11v6',
  close: 'M18 6L6 18M6 6l12 12',
  refresh: 'M21 12a9 9 0 1 1-3-6.7L21 8M21 3v5h-5',
  bus: 'M5 17h14V6a2 2 0 0 0-2-2H7a2 2 0 0 0-2 2v11zM5 11h14M8 17v3M16 17v3M8.5 14h.01M15.5 14h.01',
  pin: 'M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11zM12 12a2 2 0 1 0 0-4 2 2 0 0 0 0 4z',
  chevron: 'M9 6l6 6-6 6',
  edit: 'M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z',
  check: 'M5 12l5 5 9-10',
  back: 'M15 6l-6 6 6 6',
  map: 'M9 4L3 6v14l6-2 6 2 6-2V4l-6 2-6-2zM9 4v14M15 6v14',
  locate: 'M12 19a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM12 2v3M12 19v3M2 12h3M19 12h3M12 13a1 1 0 1 0 0-2 1 1 0 0 0 0 2z',
}

/* ---------- App ---------- */
export default function App() {
  const [favs, setFavs] = useLocalStorage('bus.favs', [])
  const [tab, setTab] = useState(() => readStack()[0]?.tab || 'favs')
  const [editing, setEditing] = useState(false)
  const [toast, setToast] = useState(null)
  const toastTimer = useRef()
  const [mapMode, setMapMode] = useState('map')
  const mapMemory = useRef({}).current
  const geo = useGeolocation()
  const nav = useBackStack((stack) => stack.length && setTab(stack[0].tab))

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
  const route = layers.find((l) => l.type === 'route')
  const pushStop = (stop) => nav.push({ type: 'stop', tab, stop })
  const pushRoute = (r) => nav.push({ type: 'route', tab, ...r })
  // tocar otra parada cambia la tarjeta abierta sin apilar historial; tocar el mapa la cierra
  const selectOnMap = (stop) => {
    if (!stop) {
      if (peek) nav.back()
      return
    }
    buzz()
    const layer = { type: 'peek', tab, stop }
    if (peek) nav.replaceTop(layer)
    else nav.push(layer)
  }
  const goTab = (t) => {
    buzz()
    nav.clear()
    setTab(t)
  }

  const showToast = (t) => {
    setToast(t)
    clearTimeout(toastTimer.current)
    toastTimer.current = setTimeout(() => setToast(null), 4200)
  }
  const isFav = useCallback((id) => favs.some((f) => f.id === id), [favs])

  const toggleFav = (s) => {
    buzz()
    if (isFav(s.id)) {
      removeFav(s.id)
    } else {
      setFavs((fs) => [...fs, { id: s.id, name: s.name, lines: s.lines || [] }])
      showToast({ msg: 'Añadida a favoritos' })
    }
  }
  const removeFav = (id) => {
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
      <div className="glow" aria-hidden="true" />
      {tab === 'favs' && (
        <Favorites favs={favs} editing={editing} setEditing={setEditing} onRemove={removeFav} onOpenRoute={pushRoute} goSearch={() => goTab('search')} />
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
    </div>
  )
}

/* ---------- Favoritos ---------- */
function Favorites({ favs, editing, setEditing, onRemove, onOpenRoute, goSearch }) {
  const { data, busy, now, refresh } = useArrivals(favs)

  return (
    <>
      <header className="hero">
        <div className="hero-row">
          <div>
            <p className="eyebrow">EMT Madrid</p>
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
            <div className="bigicon"><Icon d={I.bus} size={46} sw={1.8} /></div>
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

// Resume el estado de las paradas en pantalla: manda la más antigua, y los fallos se avisan.
function LiveStatus({ states, busy, now }) {
  const failed = states.filter((s) => s?.error).length
  const times = states.map((s) => s?.t).filter(Boolean)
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

function StopCard({ stop, state, now, editing, onRemove, onOpenRoute }) {
  const lines = state?.lines
  const keys = lines ? Object.keys(lines).sort((a, b) => lines[a][0].eta - lines[b][0].eta) : []
  const stale = Boolean(lines && (state.error || now - state.t > MAX_EXTRAPOLATE_MS))
  return (
    <section className={`card ${editing ? 'editing' : ''} ${stale ? 'is-stale' : ''}`}>
      <div className="card-head">
        <div className="card-title">
          <span className="stopno"><Icon d={I.pin} size={13} sw={2.4} /> {stop.id}</span>
          <h3>{stop.name}</h3>
        </div>
        {editing && (
          <button className="del" aria-label={`Borrar ${stop.name}`} onClick={onRemove}>
            <Icon d={I.trash} size={20} />
          </button>
        )}
      </div>

      {!state && <div className="skeleton" />}
      {state?.error && !lines && <p className="err">No se pudo cargar: {state.error}</p>}
      {stale && (
        <p className="stale-note" role="status">
          {state.error ? `No se pudo actualizar. Datos de ${ago(state.t, now)}.` : `Datos de ${ago(state.t, now)}. Actualizando…`}
        </p>
      )}
      {lines && !keys.length && <p className="muted pad">Sin autobuses próximos en esta parada.</p>}

      {keys.map((line) => {
        const [a, b] = lines[line]
        const eta = liveEta(a.eta, state.t, now)
        const fa = fmtEta(eta)
        const fb = b && fmtEta(liveEta(b.eta, state.t, now))
        const pct = Number.isFinite(eta) && eta < NO_ETA ? Math.max(6, 100 - Math.min(100, (eta / MAX_BAR_SEC) * 100)) : 0
        return (
          <button key={line} className="arrival" onClick={() => { buzz(); onOpenRoute({ stop, line, bus: a, dest: a.dest, t: state.t }) }}>
            <LineChip line={line} />
            <span className="mid">
              <span className="dest">{a.dest || 'Destino'}</span>
              <span className="bar"><i className={fa.cls} style={{ width: `${pct}%` }} /></span>
              <span className="sub">{fmtDist(a.dist)}{fb ? ` · siguiente ${fb.num}${fb.unit ? ' ' + fb.unit : ''}` : ''}</span>
            </span>
            <span className={`eta ${fa.cls}`}>
              <b>{fa.num}</b>
              {fa.unit && <small>{fa.unit}</small>}
            </span>
            <Icon d={I.chevron} size={18} />
          </button>
        )
      })}
    </section>
  )
}

/* ---------- fila de parada (resultados y cercanas) ---------- */
const StarButton = ({ fav, onClick }) => (
  <button type="button" className={`star ${fav ? 'on' : ''}`} aria-label={fav ? 'Quitar de favoritos' : 'Añadir a favoritos'} onClick={onClick}>
    <Icon d={I.star} size={26} fill={fav} />
  </button>
)

const StopNumber = ({ id }) => <span className="stopno"><Icon d={I.pin} size={13} sw={2.4} /> {id}</span>

const StopLines = ({ lines = [] }) => (
  <span className="chips">
    {lines.slice(0, 9).map((l) => <LineChip key={l} line={l} small />)}
    {lines.length > 9 && <span className="more">+{lines.length - 9}</span>}
  </span>
)

function StopRow({ stop, distance, fav, onOpen, onToggleFav }) {
  return (
    <div className="result">
      <button type="button" id={`result-${stop.id}`} className="info result-open" onClick={onOpen}>
        {distance == null ? (
          <StopNumber id={stop.id} />
        ) : (
          <span className="result-meta">
            <StopNumber id={stop.id} />
            <span className="distance">{fmtDist(distance)}</span>
          </span>
        )}
        <strong>{stop.name}</strong>
        <StopLines lines={stop.lines} />
      </button>
      <StarButton fav={fav} onClick={onToggleFav} />
    </div>
  )
}

const StopsError = ({ message, onRetry }) => (
  <div className="err" role="alert">
    No se pudieron cargar las paradas: {message}
    <button type="button" className="retry" onClick={onRetry}>Reintentar</button>
  </div>
)

/* ---------- Buscador ---------- */
function Search({ open, onOpen, onBack, isFav, toggleFav, onOpenRoute }) {
  const [q, setQ] = useState('')
  const { stops, err, retry } = useStops()
  const results = useMemo(() => (stops ? searchStops(stops, q) : []), [stops, q])
  const openStop = useStopReturn(open, onOpen)

  if (open) {
    return <StopView stop={open} fav={isFav(open.id)} onToggleFav={() => toggleFav(open)} onBack={onBack} onOpenRoute={onOpenRoute} />
  }

  return (
    <>
      <header className="hero">
        <p className="eyebrow">EMT Madrid</p>
        <h1>Buscar parada</h1>
        <label className="searchbox">
          <Icon d={I.search} size={22} />
          <input autoFocus={!q} enterKeyHint="search" inputMode="search" autoComplete="off" autoCorrect="off" placeholder="Nº de parada o nombre" value={q} onChange={(e) => setQ(e.target.value)} />
          {q && (
            <button type="button" aria-label="Borrar búsqueda" onClick={() => setQ('')}><Icon d={I.close} size={18} /></button>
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
        {stops && !q && (
          <div className="empty small">
            <div className="bigicon"><Icon d={I.pin} size={40} sw={1.8} /></div>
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

/* ---------- Cercanas: mapa y lista ---------- */
function Nearby({ geo, mode, setMode, mapMemory, open, peek, onSelect, onOpen, onBack, isFav, toggleFav, onOpenRoute }) {
  const { stops, err, retry } = useStops()
  const { pos, status, request } = geo
  const visible = useVisible()
  const [centerOn, setCenterOn] = useState(null)
  const nearest = useMemo(() => (stops && pos ? nearestStops(stops, pos) : []), [stops, pos])
  const far = isFar(nearest)
  const openStop = useStopReturn(open, onOpen)
  const clearCenter = useCallback(() => setCenterOn(null), [])

  // se pide al entrar en la pestaña y se refresca al volver del segundo plano
  useEffect(() => {
    if (visible) request()
  }, [visible, request])

  if (open) {
    return <StopView stop={open} fav={isFav(open.id)} onToggleFav={() => toggleFav(open)} onBack={onBack} onOpenRoute={onOpenRoute} />
  }

  const recenter = async () => {
    buzz()
    if (pos) setCenterOn({ ...pos })
    const fresh = await request()
    if (fresh) setCenterOn(fresh)
  }
  const problem = ['denied', 'unsupported', 'error'].includes(status)
  const locating = !pos && (status === 'idle' || status === 'loading')

  return (
    <>
      <header className="hero nearby-hero">
        <p className="eyebrow">EMT Madrid</p>
        <h1>Cerca de ti</h1>
        <div className="segmented" role="group" aria-label="Cómo ver las paradas">
          {[['map', 'Mapa', I.map], ['list', 'Lista', I.pin]].map(([id, label, icon]) => (
            <button key={id} type="button" className={mode === id ? 'on' : ''} aria-pressed={mode === id} onClick={() => setMode(id)}>
              <Icon d={icon} size={18} /> {label}
            </button>
          ))}
        </div>
      </header>

      {mode === 'map' ? (
        <main className="map-main">
          <div className={`map-wrap ${peek ? 'has-peek' : ''}`}>
            <MapBoundary>
              <Suspense fallback={<div className="skeleton tall map-loading" />}>
                <StopMap
                  stops={stops}
                  userPos={pos}
                  autoCenter={stops && !far ? pos : null}
                  centerOn={centerOn}
                  onCentered={clearCenter}
                  selected={peek}
                  isFav={isFav}
                  onSelect={onSelect}
                  memory={mapMemory}
                />
              </Suspense>
            </MapBoundary>
            <div className="map-notices">
              {!stops && !err && <p className="map-note" role="status">Cargando paradas…</p>}
              {err && <StopsError message={err} onRetry={retry} />}
              {locating && <p className="map-note" role="status">Buscando tu ubicación…</p>}
              {problem && <GeoProblem status={status} onRetry={request} compact />}
              {far && <p className="map-note" role="status">Estás lejos de Madrid: la parada más cercana está a {fmtDist(nearest[0].dist)}.</p>}
            </div>
            <button type="button" className={`map-locate ${status === 'loading' ? 'busy' : ''}`} aria-label="Centrar en mi posición" onClick={recenter}>
              <Icon d={I.locate} size={24} />
            </button>
            {peek && (
              <StopPeek
                stop={peek}
                distance={pos ? haversine(pos, peek) : null}
                fav={isFav(peek.id)}
                onToggleFav={() => toggleFav(peek)}
                onOpen={() => openStop(peek)}
                onClose={() => onSelect(null)}
              />
            )}
          </div>
        </main>
      ) : (
        <main>
          {problem && <GeoProblem status={status} onRetry={request} />}
          {locating && (
            <>
              <p className="hint-c" role="status">Buscando tu ubicación…</p>
              <div className="skeleton tall" />
            </>
          )}
          {pos && !stops && (err ? <StopsError message={err} onRetry={retry} /> : (
            <>
              <p className="hint-c" role="status">Cargando paradas… (solo la primera vez)</p>
              <div className="skeleton tall" />
            </>
          ))}
          {far && (
            <div className="empty small">
              <div className="bigicon"><Icon d={I.pin} size={40} sw={1.8} /></div>
              <h2>Estás lejos de Madrid</h2>
              <p>La parada de la EMT más cercana está a {fmtDist(nearest[0].dist)}.</p>
              <button type="button" className="primary" onClick={() => { mapMemory.view = null; setMode('map') }}>
                <Icon d={I.map} size={20} /> Ver el mapa de Madrid
              </button>
            </div>
          )}
          {!far && nearest.length > 0 && (
            <>
              <div className="near-bar">
                <span>Las {nearest.length} más cercanas</span>
                <button type="button" disabled={status === 'loading'} onClick={() => { buzz(); request() }}>
                  <Icon d={I.locate} size={18} /> {status === 'loading' ? 'Ubicando…' : 'Actualizar ubicación'}
                </button>
              </div>
              {nearest.map((s) => (
                <StopRow key={s.id} stop={s} distance={s.dist} fav={isFav(s.id)} onOpen={() => openStop(s)} onToggleFav={() => toggleFav(s)} />
              ))}
            </>
          )}
        </main>
      )}
    </>
  )
}

function GeoProblem({ status, onRetry, compact }) {
  const title = {
    denied: 'Sin permiso de ubicación',
    unsupported: 'Ubicación no disponible',
    error: 'No se pudo obtener tu ubicación',
  }[status]
  return (
    <div className={`geo-note ${compact ? 'compact' : ''}`} role="status">
      <strong>{title}</strong>
      {status === 'denied' && (
        <details open={!compact}>
          <summary>Cómo activarla</summary>
          <p>Android (Chrome): toca el icono junto a la dirección, entra en Permisos y permite Ubicación. Si la app está instalada: Ajustes del móvil, Aplicaciones, Bus Madrid (o Chrome), Permisos, Ubicación.</p>
          <p>iPhone: Ajustes, Privacidad y seguridad, Localización, Sitios web de Safari, «Al usar la app».</p>
          <p>Después vuelve aquí y pulsa Reintentar.</p>
        </details>
      )}
      {status === 'unsupported' && <p>Este navegador no permite obtenerla. Abre la app con https en un navegador actualizado.</p>}
      {status === 'error' && <p>Comprueba que el GPS está activado e inténtalo de nuevo.</p>}
      {status !== 'unsupported' && <button type="button" className="retry" onClick={() => { buzz(); onRetry() }}>Reintentar</button>}
    </div>
  )
}

function StopPeek({ stop, distance, fav, onToggleFav, onOpen, onClose }) {
  return (
    <section className="peek" aria-label={`Parada ${stop.id}`}>
      <div className="peek-head">
        <div className="peek-info">
          <span className="result-meta">
            <StopNumber id={stop.id} />
            {distance != null && <span className="distance">{fmtDist(distance)}</span>}
          </span>
          <strong>{stop.name}</strong>
          <StopLines lines={stop.lines} />
        </div>
        <StarButton fav={fav} onClick={onToggleFav} />
        <button type="button" className="icon-btn light" aria-label="Cerrar" onClick={onClose}><Icon d={I.close} size={20} /></button>
      </div>
      <button type="button" className="primary peek-cta" onClick={onOpen}>
        <Icon d={I.bus} size={20} /> Ver tiempos
      </button>
    </section>
  )
}

// Si falla la descarga del módulo del mapa (sin red, o versión nueva desplegada) no debe caer la app.
class MapBoundary extends Component {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  render() {
    if (!this.state.failed) return this.props.children
    return (
      <div className="err map-failed" role="alert">
        No se pudo cargar el mapa. Comprueba tu conexión.
        <button type="button" className="retry" onClick={() => window.location.reload()}>Recargar</button>
      </div>
    )
  }
}

/* ---------- Parada (sin guardarla) ---------- */
function StopView({ stop, fav, onToggleFav, onBack, onOpenRoute }) {
  const { data, busy, now, refresh } = useArrivals([stop])

  return (
    <>
      <header className="hero">
        <div className="hero-row stop-view-bar">
          <button autoFocus className="icon-btn" aria-label="Volver" onClick={() => { buzz(); onBack() }}>
            <Icon d={I.back} size={22} />
          </button>
          <div className="hero-actions">
            <button className={`icon-btn ${busy ? 'spin' : ''}`} aria-label="Actualizar" onClick={() => { buzz(); refresh() }}>
              <Icon d={I.refresh} size={20} />
            </button>
            <button className={`icon-btn ${fav ? 'on' : ''}`} aria-label={fav ? 'Quitar de favoritos' : 'Añadir a favoritos'} onClick={onToggleFav}>
              <Icon d={I.star} size={22} fill={fav} />
            </button>
          </div>
        </div>
        <p className="eyebrow">EMT Madrid</p>
        <h1>Tiempos</h1>
        <LiveStatus states={[data[stop.id]]} busy={busy} now={now} />
      </header>
      <main>
        <StopCard stop={stop} state={data[stop.id]} now={now} onOpenRoute={onOpenRoute} />
      </main>
    </>
  )
}

/* ---------- Recorrido ---------- */
function RouteSheet({ stop, line, bus, dest, t, onClose }) {
  const [r, setR] = useState(null)
  const [err, setErr] = useState('')
  const [dy, setDy] = useState(0)
  const startY = useRef(null)
  const scrolled = useRef(false)

  // la hoja se abre con la foto de un bus; después sigue a ese mismo bus en los refrescos
  const { data, now } = useArrivals([stop])
  const state = data[stop.id]
  const newer = Boolean(state?.lines && state.t > t)
  const match = newer ? state.lines[line]?.find((a) => a.bus === bus.bus) : null
  const gone = newer && !match
  const current = match || bus
  const since = match ? state.t : t
  const stale = !gone && now - since > MAX_EXTRAPOLATE_MS
  const dist = gone ? NaN : current.dist

  useEffect(() => {
    let alive = true
    getRoute(line, stop.id, { dist })
      .then((x) => { if (alive) { setR(x); setErr('') } })
      .catch((e) => alive && setErr(e.message))
    return () => { alive = false }
  }, [line, stop.id, dist])

  useEffect(() => {
    if (!r || scrolled.current) return
    scrolled.current = true
    document.getElementById('bus-marker')?.scrollIntoView({ block: 'center', behavior: 'smooth' })
  }, [r])

  useEffect(() => {
    document.body.style.overflow = 'hidden'
    return () => { document.body.style.overflow = '' }
  }, [])

  // deslizar hacia abajo desde la cabecera cierra la hoja
  const down = (e) => { startY.current = e.touches[0].clientY }
  const move = (e) => { if (startY.current != null) setDy(Math.max(0, e.touches[0].clientY - startY.current)) }
  const up = () => {
    // al cerrar no se recoloca: la hoja se desmonta cuando el historial retrocede
    if (dy > 110) onClose()
    else setDy(0)
    startY.current = null
  }

  const f = fmtEta(gone ? NaN : liveEta(current.eta, since, now))
  const from = r ? Math.max(0, (r.busIdx >= 0 ? r.busIdx : r.userIdx) - 2) : 0
  const to = r ? Math.min(r.stops.length, r.userIdx + 7) : 0

  return (
    <div className="sheet-bg" onClick={onClose} style={{ opacity: 1 - dy / 600 }}>
      <div className="sheet" onClick={(e) => e.stopPropagation()} style={{ transform: dy ? `translateY(${dy}px)` : undefined, transition: dy ? 'none' : undefined }}>
        <div className="sheet-top" onTouchStart={down} onTouchMove={move} onTouchEnd={up}>
          <div className="grab" />
          <div className="sheet-head">
            <LineChip line={line} />
            <div>
              <strong>{dest || 'Recorrido'}</strong>
              <small>Parada {stop.id} · {stop.name}</small>
            </div>
            <button className="icon-btn light" aria-label="Cerrar" onClick={onClose}><Icon d={I.close} size={20} /></button>
          </div>
        </div>

        <div className="sheet-body">
          <div className={`sheet-eta ${stale ? 'is-stale' : ''}`}>
            <span className={`eta big ${f.cls}`}><b>{f.num}</b>{f.unit && <small>{f.unit}</small>}</span>
            <span className="eta-info">
              <strong>{fmtDist(dist)}</strong>
              <small>hasta tu parada{bus.bus ? ` · bus ${bus.bus}` : ''}</small>
            </span>
          </div>
          {stale && <p className="stale-note" role="status">Datos de {ago(since, now)}.</p>}
          {gone && <p className="stale-note" role="status">Este autobús ya no figura entre los próximos de la parada.</p>}

          {!r && !err && <div className="skeleton tall" />}
          {err && <p className="err">{err}</p>}
          {r && (
            <ol className="route">
              {r.stops.slice(from, to).map((s, i) => {
                const idx = from + i
                const passed = idx <= r.busIdx
                const isUser = idx === r.userIdx
                const isBus = idx === r.busIdx
                return (
                  <li key={s.id + idx} className={`${passed ? 'passed' : ''} ${isUser ? 'user' : ''}`}>
                    <span className="dot" />
                    <div>
                      <span>{s.name}</span>
                      {isUser && <em>Tu parada</em>}
                    </div>
                    {isBus && <span id="bus-marker" className="busmark"><Icon d={I.bus} size={15} /> Bus aquí</span>}
                  </li>
                )
              })}
            </ol>
          )}
          {r && r.busIdx >= 0 && <p className="hint-c dark">Posición estimada según la distancia del bus a la parada.</p>}
        </div>
      </div>
    </div>
  )
}
