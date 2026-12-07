import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { getArrivals, getRoute, getStops, searchStops } from './api.js'

const REFRESH_MS = 20000
const MAX_BAR_SEC = 20 * 60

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
const buzz = (ms = 12) => navigator.vibrate?.(ms)

/* ---------- formato ---------- */
function fmtEta(sec) {
  if (!Number.isFinite(sec) || sec >= 999999) return { num: '—', unit: '', cls: 'none' }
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
}

/* ---------- App ---------- */
export default function App() {
  const [favs, setFavs] = useLocalStorage('bus.favs', [])
  const [tab, setTab] = useState('favs')
  const [editing, setEditing] = useState(false)
  const [route, setRoute] = useState(null)
  const [toast, setToast] = useState(null)
  const toastTimer = useRef()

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
      {tab === 'favs' ? (
        <Favorites favs={favs} editing={editing} setEditing={setEditing} onRemove={removeFav} onOpenRoute={setRoute} goSearch={() => setTab('search')} />
      ) : (
        <Search isFav={isFav} toggleFav={toggleFav} />
      )}

      {toast && (
        <div className="toast" role="status">
          <span>{toast.msg}</span>
          {toast.undo && <button onClick={toast.undo}>Deshacer</button>}
        </div>
      )}

      <nav className="tabs">
        <button className={tab === 'favs' ? 'on' : ''} onClick={() => { buzz(); setTab('favs') }}>
          <Icon d={I.star} fill={tab === 'favs'} size={22} />
          <span>Favoritos</span>
          {favs.length > 0 && <b>{favs.length}</b>}
        </button>
        <button className={tab === 'search' ? 'on' : ''} onClick={() => { buzz(); setTab('search') }}>
          <Icon d={I.search} size={22} />
          <span>Buscar</span>
        </button>
      </nav>

      {route && <RouteSheet {...route} onClose={() => setRoute(null)} />}
    </div>
  )
}

/* ---------- Favoritos ---------- */
function Favorites({ favs, editing, setEditing, onRemove, onOpenRoute, goSearch }) {
  const [data, setData] = useState({})
  const [busy, setBusy] = useState(false)
  const [now, setNow] = useState(Date.now())

  const load = useCallback(async (list) => {
    setBusy(true)
    await Promise.all(
      list.map(async (f) => {
        try {
          const lines = await getArrivals(f.id)
          setData((d) => ({ ...d, [f.id]: { lines, t: Date.now() } }))
        } catch (e) {
          setData((d) => ({ ...d, [f.id]: { ...d[f.id], error: e.message } }))
        }
      })
    )
    setBusy(false)
  }, [])

  const ids = favs.map((f) => f.id).join(',')
  useEffect(() => {
    load(favs)
    const t = setInterval(() => load(favs), REFRESH_MS)
    return () => clearInterval(t)
  }, [ids, load]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [])

  // al volver a la app (desde segundo plano) se actualiza al instante
  useEffect(() => {
    const vis = () => document.visibilityState === 'visible' && load(favs)
    document.addEventListener('visibilitychange', vis)
    return () => document.removeEventListener('visibilitychange', vis)
  }, [ids, load]) // eslint-disable-line react-hooks/exhaustive-deps

  const last = Math.max(0, ...Object.values(data).map((d) => d.t || 0))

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
              <button className={`icon-btn ${busy ? 'spin' : ''}`} aria-label="Actualizar" onClick={() => { buzz(); load(favs) }}>
                <Icon d={I.refresh} size={20} />
              </button>
              <button className={`icon-btn ${editing ? 'on' : ''}`} aria-label={editing ? 'Terminar edición' : 'Editar favoritos'} onClick={() => { buzz(); setEditing(!editing) }}>
                <Icon d={editing ? I.check : I.edit} size={20} />
              </button>
            </div>
          )}
        </div>
        {favs.length > 0 && (
          <p className="live">
            <i className={busy ? 'dot busy' : 'dot'} />
            {last ? `Actualizado ${ago(last, now)}` : 'Cargando tiempos…'}
          </p>
        )}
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
            <StopCard key={f.id} stop={f} state={data[f.id]} editing={editing} onRemove={() => onRemove(f.id)} onOpenRoute={onOpenRoute} />
          ))
        )}
      </main>
    </>
  )
}

function StopCard({ stop, state, editing, onRemove, onOpenRoute }) {
  const lines = state?.lines
  const keys = lines ? Object.keys(lines).sort((a, b) => lines[a][0].eta - lines[b][0].eta) : []
  return (
    <section className={`card ${editing ? 'editing' : ''}`}>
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
      {lines && !keys.length && <p className="muted pad">Sin autobuses próximos en esta parada.</p>}

      {keys.map((line) => {
        const [a, b] = lines[line]
        const fa = fmtEta(a.eta)
        const fb = b && fmtEta(b.eta)
        const pct = Number.isFinite(a.eta) && a.eta < 999999 ? Math.max(6, 100 - Math.min(100, (a.eta / MAX_BAR_SEC) * 100)) : 0
        return (
          <button key={line} className="arrival" onClick={() => { buzz(); onOpenRoute({ stop, line, bus: a, dest: a.dest }) }}>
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

/* ---------- Buscador ---------- */
function Search({ isFav, toggleFav }) {
  const [q, setQ] = useState('')
  const [stops, setStops] = useState(null)
  const [err, setErr] = useState('')

  useEffect(() => {
    getStops().then(setStops).catch((e) => setErr(e.message))
  }, [])

  const results = useMemo(() => (stops ? searchStops(stops, q) : []), [stops, q])

  return (
    <>
      <header className="hero">
        <p className="eyebrow">EMT Madrid</p>
        <h1>Buscar parada</h1>
        <label className="searchbox">
          <Icon d={I.search} size={22} />
          <input autoFocus enterKeyHint="search" inputMode="search" autoComplete="off" autoCorrect="off" placeholder="Nº de parada o nombre" value={q} onChange={(e) => setQ(e.target.value)} />
          {q && (
            <button type="button" aria-label="Borrar búsqueda" onClick={() => setQ('')}><Icon d={I.close} size={18} /></button>
          )}
        </label>
      </header>
      <main>
        {err && <p className="err">No se pudieron cargar las paradas: {err}</p>}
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
          <div key={s.id} className="result">
            <div className="info">
              <span className="stopno"><Icon d={I.pin} size={13} sw={2.4} /> {s.id}</span>
              <strong>{s.name}</strong>
              <div className="chips">
                {s.lines.slice(0, 9).map((l) => <LineChip key={l} line={l} small />)}
                {s.lines.length > 9 && <span className="more">+{s.lines.length - 9}</span>}
              </div>
            </div>
            <button className={`star ${isFav(s.id) ? 'on' : ''}`} aria-label={isFav(s.id) ? 'Quitar de favoritos' : 'Añadir a favoritos'} onClick={() => toggleFav(s)}>
              <Icon d={I.star} size={26} fill={isFav(s.id)} />
            </button>
          </div>
        ))}
      </main>
    </>
  )
}

/* ---------- Recorrido ---------- */
function RouteSheet({ stop, line, bus, dest, onClose }) {
  const [r, setR] = useState(null)
  const [err, setErr] = useState('')
  const [dy, setDy] = useState(0)
  const startY = useRef(null)

  useEffect(() => {
    let alive = true
    getRoute(line, stop.id, bus).then((x) => alive && setR(x)).catch((e) => alive && setErr(e.message))
    return () => { alive = false }
  }, [line, stop.id, bus])

  useEffect(() => {
    if (r) document.getElementById('bus-marker')?.scrollIntoView({ block: 'center', behavior: 'smooth' })
  }, [r])

  useEffect(() => {
    document.body.style.overflow = 'hidden'
    return () => { document.body.style.overflow = '' }
  }, [])

  // deslizar hacia abajo desde la cabecera cierra la hoja
  const down = (e) => { startY.current = e.touches[0].clientY }
  const move = (e) => { if (startY.current != null) setDy(Math.max(0, e.touches[0].clientY - startY.current)) }
  const up = () => {
    if (dy > 110) onClose()
    setDy(0)
    startY.current = null
  }

  const f = fmtEta(bus.eta)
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
          <div className="sheet-eta">
            <span className={`eta big ${f.cls}`}><b>{f.num}</b>{f.unit && <small>{f.unit}</small>}</span>
            <span className="eta-info">
              <strong>{fmtDist(bus.dist)}</strong>
              <small>hasta tu parada{bus.bus ? ` · bus ${bus.bus}` : ''}</small>
            </span>
          </div>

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
