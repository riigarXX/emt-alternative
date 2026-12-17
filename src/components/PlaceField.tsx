// Campo de origen o destino con autocompletado (patrón combobox de ARIA): mi ubicación, destinos
// recientes, paradas del listado y direcciones de CartoCiudad.
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { searchStops } from '../lib/api'
import { errorMessage } from '../lib/errors'
import { buzz } from '../lib/format'
import { placeEnd, resolvePlace, searchPlaces, stopEnd, type FixedEnd, type Place, type TripEnd } from '../lib/places'
import type { Stop } from '../lib/types'
import { Icon, I } from './Icon'

export const MIN_CHARS = 3
const DEBOUNCE_MS = 300
const MAX_STOPS = 4

type Option =
  | { key: string; kind: 'me'; label: string; sublabel: string }
  | { key: string; kind: 'recent'; label: string; sublabel: string; end: FixedEnd }
  | { key: string; kind: 'stop'; label: string; sublabel: string; stop: Stop }
  | { key: string; kind: 'place'; label: string; sublabel: string; place: Place }

const ICONS: Record<Option['kind'], string> = { me: I.locate, recent: I.refresh, stop: I.bus, place: I.pin }

export const endLabel = (e: TripEnd | null) => (!e ? '' : e.kind === 'me' ? 'Mi ubicación' : e.label)

interface Props {
  id: string
  label: string
  value: TripEnd | null
  onChange: (e: TripEnd) => void
  allowMe: boolean
  stops: Stop[] | null
  recents: FixedEnd[]
  placeholder: string
}

export function PlaceField({ id, label, value, onChange, allowMe, stops, recents, placeholder }: Props) {
  const [editing, setEditing] = useState(false)
  const [q, setQ] = useState('')
  const [active, setActive] = useState(-1)
  const [places, setPlaces] = useState<{ q: string; list: Place[] } | null>(null)
  const [searching, setSearching] = useState(false)
  const [err, setErr] = useState('')
  const [resolving, setResolving] = useState(false)
  const resolveCtrl = useRef<AbortController | null>(null)
  const input = useRef<HTMLInputElement>(null)
  const query = q.trim()
  const listId = `${id}-list`

  // direcciones: con pausa al teclear y cancelando la consulta anterior
  useEffect(() => {
    if (!editing || query.length < MIN_CHARS || /^\d+$/.test(query)) {
      setSearching(false)
      return
    }
    const ctrl = new AbortController()
    setSearching(true)
    setErr('')
    const timer = setTimeout(() => {
      searchPlaces(query, ctrl.signal)
        .then((list) => setPlaces({ q: query, list }))
        .catch((e: unknown) => { if (!ctrl.signal.aborted) setErr(errorMessage(e)) })
        .finally(() => { if (!ctrl.signal.aborted) setSearching(false) })
    }, DEBOUNCE_MS)
    return () => {
      clearTimeout(timer)
      ctrl.abort()
    }
  }, [query, editing])

  useEffect(() => () => resolveCtrl.current?.abort(), [])

  const options = useMemo((): Option[] => {
    const out: Option[] = []
    if (!query) {
      if (allowMe) out.push({ key: 'me', kind: 'me', label: 'Mi ubicación', sublabel: 'Usa el GPS del dispositivo' })
      for (const end of recents) out.push({ key: `recent-${end.kind}-${end.id}`, kind: 'recent', label: end.label, sublabel: end.sublabel, end })
      return out
    }
    // por número de parada basta un dígito; por nombre, como las direcciones
    if (stops && (/^\d+$/.test(query) || query.length >= MIN_CHARS)) {
      for (const s of searchStops(stops, query, MAX_STOPS)) {
        if (Number.isFinite(s.lat)) out.push({ key: `stop-${s.id}`, kind: 'stop', label: s.name || `Parada ${s.id}`, sublabel: `Parada ${s.id}`, stop: s })
      }
    }
    if (places?.q === query) for (const p of places.list) out.push({ key: `place-${p.id}`, kind: 'place', label: p.label, sublabel: p.sublabel, place: p })
    return out
  }, [query, allowMe, recents, stops, places])

  useEffect(() => setActive(-1), [options])

  const hasPlaces = options.some((o) => o.kind === 'place')
  const open = editing && (options.length > 0 || Boolean(query))

  const close = () => {
    setEditing(false)
    setQ('')
    setActive(-1)
  }

  const choose = async (o: Option) => {
    buzz()
    setErr('')
    if (o.kind === 'me') onChange({ kind: 'me' })
    else if (o.kind === 'recent') onChange(o.end)
    else if (o.kind === 'stop') {
      const end = stopEnd(o.stop)
      if (end) onChange(end)
    } else {
      resolveCtrl.current?.abort()
      const ctrl = (resolveCtrl.current = new AbortController())
      setResolving(true)
      try {
        onChange(placeEnd(await resolvePlace(o.place, ctrl.signal)))
      } catch (e) {
        if (!ctrl.signal.aborted) setErr(errorMessage(e))
        return
      } finally {
        if (!ctrl.signal.aborted) setResolving(false)
      }
    }
    close()
    input.current?.blur()
  }

  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      if (!editing) setEditing(true)
      if (!options.length) return
      // -1 es el propio campo: el recorrido da la vuelta pasando por él
      const n = options.length
      setActive((a) => (e.key === 'ArrowDown' ? (a + 1 >= n ? -1 : a + 1) : a <= -1 ? n - 1 : a - 1))
    } else if (e.key === 'Enter') {
      const o = options[active] ?? (options.length === 1 ? options[0] : undefined)
      if (o) {
        e.preventDefault()
        void choose(o)
      }
    } else if (e.key === 'Escape') {
      if (editing) {
        e.preventDefault()
        close()
      }
    }
  }

  const status = !editing
    ? ''
    : resolving
      ? 'Localizando la dirección…'
      : query && searching
        ? 'Buscando…'
        : query.length >= MIN_CHARS || /^\d+$/.test(query)
          ? options.length
            ? `${options.length} resultado${options.length === 1 ? '' : 's'}`
            : 'Sin resultados'
          : ''

  return (
    <div className={`place-field ${open ? 'open' : ''}`}>
      <label className="place-field-label" htmlFor={id}>{label}</label>
      <div className="searchbox place-field-box">
        <Icon d={value?.kind === 'me' ? I.locate : I.pin} size={18} sw={2.4} />
        <input
          ref={input}
          id={id}
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={active >= 0 && options[active] ? `${id}-opt-${active}` : undefined}
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="search"
          placeholder={editing && value ? endLabel(value) : placeholder}
          value={editing ? q : endLabel(value)}
          onFocus={() => setEditing(true)}
          onBlur={close}
          onChange={(e) => { setEditing(true); setErr(''); setQ(e.target.value) }}
          onKeyDown={onKey}
        />
        {editing && q && (
          <button type="button" aria-label="Borrar" onMouseDown={(e) => e.preventDefault()} onClick={() => setQ('')}>
            <Icon d={I.close} size={11} sw={3.2} />
          </button>
        )}
      </div>
      <ul id={listId} role="listbox" aria-label={`Sugerencias para ${label.toLowerCase()}`} className="place-options" hidden={!open}>
        {options.map((o, i) => (
          <li
            key={o.key}
            id={`${id}-opt-${i}`}
            role="option"
            aria-selected={i === active}
            className={`place-option kind-${o.kind} ${i === active ? 'active' : ''}`}
            // sin perder el foco del campo antes de elegir
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => void choose(o)}
          >
            <Icon d={ICONS[o.kind]} size={16} />
            <span className="place-option-text">
              <strong>{o.label}</strong>
              {o.sublabel && <small>{o.sublabel}</small>}
            </span>
          </li>
        ))}
      </ul>
      {open && !options.length && !searching && !resolving && status === 'Sin resultados' && (
        <p className="place-empty">Sin resultados para “{query}” en Madrid.</p>
      )}
      {open && hasPlaces && <p className="place-attrib">Direcciones: © CartoCiudad (IGN)</p>}
      {err && <p className="err place-error" role="alert">{err}</p>}
      <p className="sr-only" role="status" aria-live="polite">{status}</p>
    </div>
  )
}
