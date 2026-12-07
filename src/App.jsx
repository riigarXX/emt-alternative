import { useCallback, useEffect, useMemo, useState } from 'react'
import { getArrivals, getRoute, getStops, searchStops } from './api.js'

const REFRESH_MS = 20000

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

/* ---------- utilidades de formato ---------- */
function fmtEta(sec) {
  if (!Number.isFinite(sec) || sec >= 999999) return { text: '—', cls: 'none' }
  if (sec <= 30) return { text: 'Ahora', cls: 'now' }
  const m = Math.round(sec / 60)
  if (m < 1) return { text: '<1 min', cls: 'soon' }
  if (m > 45) return { text: '+45 min', cls: '' }
  return { text: `${m} min`, cls: m <= 3 ? 'soon' : '' }
}
const fmtDist = (m) => (!Number.isFinite(m) ? '' : m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${Math.round(m)} m`)

const lineKind = (l) => (/^N/i.test(l) ? 'night' : /^(SE|E|C|F|G|U)/i.test(l) && /[A-Za-z]/.test(l) ? 'special' : 'day')
const LineChip = ({ line, small }) => <span className={`chip ${lineKind(line)} ${small ? 'sm' : ''}`}>{line}</span>

/* ---------- iconos ---------- */
const Icon = ({ d, size = 22, fill }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill={fill ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d={d} />
  </svg>
)
const I = {
  search: 'M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16zM21 21l-4.3-4.3',
  star: 'M12 2l3.1 6.3 6.9 1-5 4.9 1.2 6.8L12 17.8 5.8 21l1.2-6.8-5-4.9 6.9-1z',
  trash: 'M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6M10 11v6M14 11v6',
  close: 'M18 6L6 18M6 6l12 12',
  refresh: 'M21 12a9 9 0 1 1-3-6.7L21 8M21 3v5h-5',
  gear: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z',
  bus: 'M5 17h14V6a2 2 0 0 0-2-2H7a2 2 0 0 0-2 2v11zM5 11h14M8 17v3M16 17v3M8.5 14h.01M15.5 14h.01',
  pin: 'M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11zM12 12a2 2 0 1 0 0-4 2 2 0 0 0 0 4z',
}

/* ---------- App ---------- */
export default function App() {
  const [favs, setFavs] = useLocalStorage('bus.favs', [])
  const [tab, setTab] = useState('favs')
  const [editing, setEditing] = useState(false)
  const [route, setRoute] = useState(null) // { stop, line, bus, dest }

  const isFav = useCallback((id) => favs.some((f) => f.id === id), [favs])
  const toggleFav = (s) =>
    setFavs((fs) => (fs.some((f) => f.id === s.id) ? fs.filter((f) => f.id !== s.id) : [...fs, { id: s.id, name: s.name, lines: s.lines || [] }]))
  const removeFav = (id) => setFavs((fs) => fs.filter((f) => f.id !== id))

  return (
    <div className="app">
      <header className="top">
        <div>
          <h1>Bus Madrid</h1>
          <p>EMT Madrid · tiempos en directo</p>
        </div>
      </header>

      <main>
        {tab === 'favs' ? (
          <Favorites favs={favs} editing={editing} setEditing={setEditing} onRemove={removeFav} onOpenRoute={setRoute} goSearch={() => setTab('search')} />
        ) : (
          <Search isFav={isFav} toggleFav={toggleFav} />
        )}
      </main>

      <nav className="tabs">
        <button className={tab === 'favs' ? 'on' : ''} onClick={() => setTab('favs')}>
          <Icon d={I.star} fill={tab === 'favs'} /> Favoritos {favs.length > 0 && <b>{favs.length}</b>}
        </button>
        <button className={tab === 'search' ? 'on' : ''} onClick={() => setTab('search')}>
          <Icon d={I.search} /> Buscar
        </button>
      </nav>

      {route && <RouteSheet {...route} onClose={() => setRoute(null)} />}
    </div>
  )
}

/* ---------- Favoritos ---------- */
function Favorites({ favs, editing, setEditing, onRemove, onOpenRoute, goSearch }) {
  const [data, setData] = useState({}) // id -> { lines, error, loading, t }

  const load = useCallback(async (list) => {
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
  }, [])

  const ids = favs.map((f) => f.id).join(',')
  useEffect(() => {
    load(favs)
    const t = setInterval(() => load(favs), REFRESH_MS)
    return () => clearInterval(t)
  }, [ids, load]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!favs.length)
    return (
      <div className="empty">
        <div className="bigicon"><Icon d={I.bus} size={44} /></div>
        <h2>Aún no tienes favoritos</h2>
        <p>Busca una parada por número o nombre y pulsa la estrella para ver aquí cuándo llega tu bus.</p>
        <button className="primary" onClick={goSearch}>Buscar parada</button>
      </div>
    )

  return (
    <>
      <div className="bar">
        <span>{favs.length} {favs.length === 1 ? 'parada' : 'paradas'}</span>
        <div>
          <button className="ghost" onClick={() => load(favs)}><Icon d={I.refresh} size={18} /> Actualizar</button>
          <button className={`ghost ${editing ? 'active' : ''}`} onClick={() => setEditing(!editing)}>{editing ? 'Listo' : 'Editar'}</button>
        </div>
      </div>
      {favs.map((f) => (
        <StopCard key={f.id} stop={f} state={data[f.id]} editing={editing} onRemove={() => onRemove(f.id)} onOpenRoute={onOpenRoute} />
      ))}
    </>
  )
}

function StopCard({ stop, state, editing, onRemove, onOpenRoute }) {
  const lines = state?.lines
  const keys = lines ? Object.keys(lines).sort((a, b) => lines[a][0].eta - lines[b][0].eta) : []
  return (
    <section className="card">
      <div className="card-head">
        <span className="stopno"><Icon d={I.pin} size={14} /> #{stop.id}</span>
        <h3>{stop.name}</h3>
        {editing && (
          <button className="del" aria-label={`Borrar ${stop.name}`} onClick={onRemove}>
            <Icon d={I.trash} size={20} />
          </button>
        )}
      </div>
      {!state && <div className="skeleton" />}
      {state?.error && !lines && <p className="err">No se pudo cargar: {state.error}</p>}
      {lines && !keys.length && <p className="muted">Sin autobuses próximos en esta parada.</p>}
      {keys.map((line) => (
        <button key={line} className="arrival" onClick={() => onOpenRoute({ stop, line, bus: lines[line][0], dest: lines[line][0].dest })}>
          <LineChip line={line} />
          <span className="dest">{lines[line][0].dest || 'Destino'}</span>
          <span className="etas">
            {lines[line].map((b, i) => {
              const f = fmtEta(b.eta)
              return (
                <span key={i} className={`eta ${f.cls} ${i ? 'second' : ''}`}>
                  {f.text}
                  <small>{fmtDist(b.dist)}</small>
                </span>
              )
            })}
          </span>
        </button>
      ))}
      {lines && keys.length > 0 && <p className="hint">Toca una línea para ver por dónde va el bus</p>}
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
      <div className="searchbox">
        <Icon d={I.search} />
        <input autoFocus inputMode="search" placeholder="Nº de parada o nombre (ej. 3936, Aluche)" value={q} onChange={(e) => setQ(e.target.value)} />
        {q && <button aria-label="Borrar búsqueda" onClick={() => setQ('')}><Icon d={I.close} size={18} /></button>}
      </div>
      {err && <p className="err">No se pudieron cargar las paradas: {err}</p>}
      {!stops && !err && <p className="muted center">Cargando paradas… (solo la primera vez)</p>}
      {stops && !q && <p className="muted center">Escribe el número o el nombre de la parada.</p>}
      {stops && q && !results.length && <p className="muted center">Sin resultados para “{q}”.</p>}
      {results.map((s) => (
        <div key={s.id} className="result">
          <div className="info">
            <span className="stopno">#{s.id}</span>
            <strong>{s.name}</strong>
            <div className="chips">{s.lines.slice(0, 10).map((l) => <LineChip key={l} line={l} small />)}</div>
          </div>
          <button className={`star ${isFav(s.id) ? 'on' : ''}`} aria-label={isFav(s.id) ? 'Quitar de favoritos' : 'Añadir a favoritos'} onClick={() => toggleFav(s)}>
            <Icon d={I.star} size={26} fill={isFav(s.id)} />
          </button>
        </div>
      ))}
    </>
  )
}

/* ---------- Recorrido del bus ---------- */
function RouteSheet({ stop, line, bus, dest, onClose }) {
  const [r, setR] = useState(null)
  const [err, setErr] = useState('')

  useEffect(() => {
    let alive = true
    const go = () => getRoute(line, stop.id, bus).then((x) => alive && setR(x)).catch((e) => alive && setErr(e.message))
    go()
    return () => { alive = false }
  }, [line, stop.id, bus])

  useEffect(() => {
    if (r) document.getElementById('bus-marker')?.scrollIntoView({ block: 'center', behavior: 'smooth' })
  }, [r])

  const f = fmtEta(bus.eta)
  // Se muestran unas pocas paradas anteriores al bus y hasta 6 posteriores a la tuya
  const from = r ? Math.max(0, (r.busIdx >= 0 ? r.busIdx : r.userIdx) - 2) : 0
  const to = r ? Math.min(r.stops.length, r.userIdx + 7) : 0

  return (
    <div className="sheet-bg" onClick={onClose}>
      <div className="sheet" onClick={(e) => e.stopPropagation()}>
        <div className="grab" />
        <div className="sheet-head">
          <LineChip line={line} />
          <div>
            <strong>{dest || 'Recorrido'}</strong>
            <small>Parada #{stop.id} · {stop.name}</small>
          </div>
          <button className="round dark" aria-label="Cerrar" onClick={onClose}><Icon d={I.close} size={20} /></button>
        </div>
        <div className="sheet-eta">
          <span className={`eta big ${f.cls}`}>{f.text}</span>
          <span>{fmtDist(bus.dist)} hasta tu parada{bus.bus ? ` · bus ${bus.bus}` : ''}</span>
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
                <li key={s.id + idx} className={`${passed ? 'passed' : ''} ${isUser ? 'user' : ''} ${idx > r.userIdx ? 'after' : ''}`}>
                  <span className="dot" />
                  <div>
                    <span>{s.name}</span>
                    {isUser && <em>Tu parada</em>}
                  </div>
                  {isBus && (
                    <span id="bus-marker" className="busmark"><Icon d={I.bus} size={16} /> Bus aquí</span>
                  )}
                </li>
              )
            })}
          </ol>
        )}
        {r && r.busIdx >= 0 && <p className="hint">Posición estimada a partir de la distancia del bus a la parada.</p>}
      </div>
    </div>
  )
}

