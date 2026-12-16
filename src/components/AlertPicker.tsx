import { useId, useState } from 'react'
import { useInstallPrompt } from '../hooks/useInstallPrompt'
import { ALERT_MINUTES, DEFAULT_ALERT_MINUTES, needsIosInstall, notificationPermission } from '../lib/alerts'
import { buzz } from '../lib/format'
import { pushAvailable, pushConfigured, ScheduleError } from '../lib/push'
import {
  ALL_DAYS,
  DAY_NAMES,
  DAY_SHORT,
  defaultWindow,
  hasDay,
  MAX_SCHEDULES,
  minToTime,
  timeToMin,
  toggleDay,
  validateSchedule,
  WEEKDAYS,
} from '../lib/schedules'
import type { LineArrivals, Stop } from '../lib/types'
import { InstallHelp } from './InstallHelp'
import { LineChip } from './LineChip'
import { ScheduleList } from './ScheduleList'
import type { StopTools } from './StopView'

interface Props {
  stop: Stop
  live: LineArrivals | undefined
  tools: StopTools
  onClose: () => void
  // favoritos con líneas elegidas: se ofrecen esas y el resto queda tras "Otras líneas"
  onlyLines?: string[]
  inCard?: boolean
}

function noteText(pushActive: boolean): string {
  if (pushActive) return 'Aviso en segundo plano: llegará aunque cierres la app.'
  if (needsIosInstall()) {
    return 'En iPhone, las notificaciones solo funcionan con la app instalada: Compartir → Añadir a pantalla de inicio, y abrirla desde el icono.'
  }
  const permission = notificationPermission()
  if (permission === 'unsupported') return 'Este navegador no permite notificaciones: el aviso solo funciona con la app abierta.'
  if (permission === 'denied') {
    return 'Las notificaciones están bloqueadas: el aviso solo funciona con la app abierta. Para activarlas, ve a Ajustes del sistema → Notificaciones y permítelas para esta app o el navegador.'
  }
  if (!pushAvailable()) return 'Este aviso solo funciona con la app abierta.'
  return permission === 'granted'
    ? 'El aviso llegará en segundo plano aunque cierres la app.'
    : 'Al activarlo se te pedirá permiso para las notificaciones: así el aviso llegará aunque cierres la app.'
}

// Los avisos programados solo existen como push (no hay respaldo dentro de la app): motivo por el
// que no se pueden usar aquí, o null si sí.
function scheduleBlocker(): string | null {
  if (!pushConfigured()) return 'Los avisos programados no están disponibles en esta versión de la app.'
  if (needsIosInstall()) {
    return 'En iPhone, los avisos programados solo funcionan con la app instalada: Compartir → Añadir a pantalla de inicio, y abrirla desde el icono.'
  }
  const permission = notificationPermission()
  if (permission === 'denied') {
    return 'Las notificaciones están bloqueadas y los avisos programados las necesitan. Para activarlas, ve a Ajustes del sistema → Notificaciones y permítelas para esta app o el navegador.'
  }
  if (permission === 'unsupported' || !pushAvailable()) return 'Este navegador no admite notificaciones push: no se pueden programar avisos.'
  return null
}

/* ---------- Selector del aviso de llegada (línea + minutos), único o programado ---------- */
export function AlertPicker({ stop, live, tools, onClose, onlyLines, inCard }: Props) {
  const alert = tools.alert?.stopId === stop.id ? tools.alert : null
  const [minutes, setMinutes] = useState(alert?.minutes ?? DEFAULT_ALERT_MINUTES)
  const [picked, setPicked] = useState<string | null>(null)
  const [showOthers, setShowOthers] = useState(false)
  const [repeat, setRepeat] = useState(false)
  const [days, setDays] = useState(WEEKDAYS)
  const [initial] = useState(() => defaultWindow(new Date()))
  const [startText, setStartText] = useState(() => minToTime(initial.start))
  const [endText, setEndText] = useState(() => minToTime(initial.end))
  const [saving, setSaving] = useState(false)
  const [saveErr, setSaveErr] = useState('')
  const lineLabel = useId()
  const minutesLabel = useId()
  const daysLabel = useId()
  const startId = useId()
  const endId = useId()
  const repeatPanel = useId()
  const installPanel = useId()
  const install = useInstallPrompt()
  const [showInstall, setShowInstall] = useState(false)

  // las líneas con buses en camino primero (por orden de llegada); si aún no hay datos, las del listado
  const liveLines = live ? Object.keys(live).sort((a, b) => live[a][0].eta - live[b][0].eta) : []
  const all = [...new Set([...liveLines, ...stop.lines])]
  const chosen = onlyLines?.length ? all.filter((l) => onlyLines.includes(l)) : all
  const preferred = chosen.length ? chosen : all
  // si el aviso activo es de una línea no elegida, se muestran todas para que se vea marcada
  const others = preferred === all ? [] : all.filter((l) => !preferred.includes(l))
  const alertInOthers = Boolean(alert && others.includes(alert.line))
  const expanded = showOthers || alertInOthers
  const lines = expanded ? [...preferred, ...others] : preferred
  // preferred va ordenada por llegada: su primera es la del bus más próximo (o la única elegida)
  const fallback = alert && all.includes(alert.line) ? alert.line : preferred[0] ?? null
  const selected = picked && lines.includes(picked) ? picked : fallback
  const Heading = inCard ? 'h4' : 'h2'
  // iPhone sin instalar: ni push ni avisos programados; se explica cómo instalarla aquí mismo
  const installHelp = needsIosInstall() && install.isIOS && (
    <>
      <button className="install-help-toggle" aria-expanded={showInstall} aria-controls={installPanel} onClick={() => { buzz(); setShowInstall(!showInstall) }}>
        Cómo instalarla
      </button>
      {showInstall && <div id={installPanel}><InstallHelp platform={install.platform} /></div>}
    </>
  )

  const schedules = tools.schedules.items
  const stopSchedules = schedules.filter((s) => s.stopId === stop.id)
  const blocker = scheduleBlocker()
  const start = timeToMin(startText)
  const end = timeToMin(endText)
  const invalid = validateSchedule({ days, start, end, minutes })
  const full = schedules.length >= MAX_SCHEDULES
  const scheduleNote =
    blocker ??
    (full
      ? `Ya tienes ${MAX_SCHEDULES} avisos programados: borra alguno para añadir otro.`
      : notificationPermission() === 'granted'
        ? 'Llegará por notificación aunque la app esté cerrada, una vez al día como mucho.'
        : 'Al guardarlo se te pedirá permiso para las notificaciones: llegará aunque la app esté cerrada.')

  const activate = () => {
    if (!selected) return
    // setAlert pide el permiso de notificaciones de forma síncrona: debe seguir dentro de este toque
    tools.setAlert(stop, selected, minutes)
    onClose()
  }

  const saveRepeat = () => {
    if (!selected || start === null || end === null || invalid || blocker || full || saving) return
    buzz()
    setSaveErr('')
    setSaving(true)
    // save pide el permiso de notificaciones: tiene que llamarse aquí, dentro del toque
    tools.schedules
      .save({ stopId: stop.id, stopName: stop.name, line: selected, minutes, days, start, end })
      .then(onClose, (e: unknown) => {
        setSaveErr(e instanceof ScheduleError ? e.message : 'No se pudo guardar el aviso programado.')
        setSaving(false)
      })
  }

  return (
    <section className={`alert-picker ${inCard ? 'in-card' : ''}`} aria-label="Aviso de llegada">
      <Heading id={lineLabel}>Línea</Heading>
      {lines.length ? (
        <div className="alert-lines" role="group" aria-labelledby={lineLabel}>
          {lines.map((line) => {
            const on = selected === line
            return (
              <button
                key={line}
                className={`alert-line ${on ? 'on' : ''}`}
                aria-pressed={on}
                aria-label={`Línea ${line}`}
                onClick={() => { buzz(); setPicked(line) }}
              >
                <LineChip line={line} />
              </button>
            )
          })}
        </div>
      ) : (
        <p className="muted">Aún no hay líneas para elegir.</p>
      )}
      {others.length > 0 && !alertInOthers && (
        <button className="lines-toggle alert-others" aria-expanded={expanded} onClick={() => { buzz(); setShowOthers(!showOthers) }}>
          {expanded ? 'Solo mis líneas' : `Otras líneas (${others.length})`}
        </button>
      )}
      <Heading id={minutesLabel}>Avisar cuando falten</Heading>
      <div className="alert-minutes" role="group" aria-labelledby={minutesLabel}>
        {ALERT_MINUTES.map((m) => (
          <button key={m} className={m === minutes ? 'on' : ''} aria-pressed={m === minutes} onClick={() => { buzz(); setMinutes(m) }}>
            {m} min
          </button>
        ))}
      </div>

      <button
        className={`alert-repeat ${repeat ? 'on' : ''}`}
        aria-pressed={repeat}
        aria-controls={repeat ? repeatPanel : undefined}
        onClick={() => { buzz(); setRepeat(!repeat); setSaveErr('') }}
      >
        Repetir cada semana
      </button>

      {repeat ? (
        <div id={repeatPanel} className="alert-schedule">
          <Heading id={daysLabel}>Días</Heading>
          <div className="schedule-days" role="group" aria-labelledby={daysLabel}>
            {DAY_SHORT.map((d, i) => {
              const on = hasDay(days, i)
              return (
                <button key={d} className={on ? 'on' : ''} aria-pressed={on} aria-label={DAY_NAMES[i]} onClick={() => { buzz(); setDays(toggleDay(days, i)) }}>
                  {d}
                </button>
              )
            })}
          </div>
          <div className="schedule-shortcuts">
            <button className={days === WEEKDAYS ? 'on' : ''} aria-pressed={days === WEEKDAYS} onClick={() => { buzz(); setDays(WEEKDAYS) }}>
              Laborables
            </button>
            <button className={days === ALL_DAYS ? 'on' : ''} aria-pressed={days === ALL_DAYS} onClick={() => { buzz(); setDays(ALL_DAYS) }}>
              Todos
            </button>
          </div>
          <div className="schedule-times">
            <label htmlFor={startId}>Desde</label>
            <input id={startId} type="time" step={60} value={startText} required onChange={(e) => setStartText(e.target.value)} />
            <label htmlFor={endId}>Hasta</label>
            <input id={endId} type="time" step={60} value={endText} required onChange={(e) => setEndText(e.target.value)} />
          </div>
          <p className="schedule-help muted">Hora de Madrid. Franja de hasta 3 horas, sin pasar de medianoche.</p>
          {invalid && !blocker && <p className="err" role="alert">{invalid}</p>}
          {saveErr && <p className="err" role="alert">{saveErr}</p>}
          <button className="primary alert-submit" disabled={!selected || Boolean(invalid || blocker) || full || saving} onClick={saveRepeat}>
            {saving ? 'Guardando…' : 'Guardar aviso programado'}
          </button>
          <p className="alert-note muted">{scheduleNote}</p>
          {installHelp}
        </div>
      ) : (
        <>
          <button className="primary alert-submit" disabled={!selected} onClick={activate}>
            {alert ? 'Actualizar aviso' : 'Activar aviso'}
          </button>
          {alert && (
            <p className="alert-active" role="status">
              <span>Aviso activo: línea {alert.line} a {alert.minutes} min o menos</span>
              <button onClick={() => { buzz(); tools.cancelAlert() }}>Cancelar aviso</button>
            </p>
          )}
          <p className="alert-note muted">{noteText(Boolean(alert?.push))}</p>
          {!alert?.push && installHelp}
        </>
      )}

      {stopSchedules.length > 0 && (
        <>
          <Heading>Avisos programados en esta parada</Heading>
          <ScheduleList items={stopSchedules} onRemove={tools.schedules.remove} />
        </>
      )}
    </section>
  )
}
