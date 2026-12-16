import { isStopId } from './alerts'
import type { Schedule } from './types'

// Avisos programados (recurrentes). Las mismas reglas están en supabase/migrations/0005_push_schedules.sql
// (validación en push_schedule_set y ventana activa en push_schedule_active): si cambian aquí, allí también.

export const SCHEDULE_TZ = 'Europe/Madrid'
export const MAX_SCHEDULES = 10
export const MAX_WINDOW_MIN = 180
export const SCHEDULE_MINUTES = { min: 1, max: 30 } as const

// Lunes primero: el índice es el bit de la máscara (bit 0 = lunes … bit 6 = domingo).
export const DAY_SHORT = ['L', 'M', 'X', 'J', 'V', 'S', 'D'] as const
export const DAY_NAMES = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'] as const
export const WEEKDAYS = 0b0011111
export const ALL_DAYS = 0b1111111

export const daysToMask = (days: readonly number[]): number =>
  days.reduce((mask, d) => (Number.isInteger(d) && d >= 0 && d < 7 ? mask | (1 << d) : mask), 0)

export const maskToDays = (mask: number): number[] => DAY_SHORT.map((_, i) => i).filter((i) => (mask & (1 << i)) !== 0)

export const hasDay = (mask: number, day: number): boolean => (mask & (1 << day)) !== 0

export const toggleDay = (mask: number, day: number): number => mask ^ (1 << day)

// "08:30" (valor de <input type="time">, con o sin segundos) → 510; null si no es una hora válida.
export function timeToMin(value: string): number | null {
  const m = /^(\d{2}):(\d{2})(?::\d{2}(?:\.\d+)?)?$/.exec(value)
  if (!m) return null
  const h = Number(m[1])
  const min = Number(m[2])
  return h < 24 && min < 60 ? h * 60 + min : null
}

export const minToTime = (min: number): string =>
  `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`

export interface ScheduleDraft {
  days: number
  start: number | null
  end: number | null
  minutes: number
}

// Motivo por el que no se puede guardar, o null si es válido.
export function validateSchedule({ days, start, end, minutes }: ScheduleDraft): string | null {
  if (!Number.isInteger(days) || days < 1 || days > ALL_DAYS) return 'Elige al menos un día.'
  if (start === null || end === null) return 'Indica la hora de inicio y la de fin.'
  if (start < 0 || end > 24 * 60) return 'Hora no válida.'
  if (end <= start) return 'La hora de fin debe ser posterior a la de inicio (sin pasar de medianoche).'
  if (end - start > MAX_WINDOW_MIN) return 'La franja no puede durar más de 3 horas.'
  if (!Number.isInteger(minutes) || minutes < SCHEDULE_MINUTES.min || minutes > SCHEDULE_MINUTES.max) return 'Minutos no válidos.'
  return null
}

// "L–V", "S–D", "Todos los días", "L, X, V", "L–X, S".
export function formatDays(mask: number): string {
  if ((mask & ALL_DAYS) === ALL_DAYS) return 'Todos los días'
  const days = maskToDays(mask)
  const runs: number[][] = []
  for (const d of days) {
    const last = runs.at(-1)
    if (last && last[last.length - 1] === d - 1) last.push(d)
    else runs.push([d])
  }
  return runs
    .map((r) => (r.length >= 3 ? `${DAY_SHORT[r[0]]}–${DAY_SHORT[r[r.length - 1]]}` : r.map((d) => DAY_SHORT[d]).join(', ')))
    .join(', ')
}

// "L–V · 08:00–08:30 · a 5 min"
export const formatSchedule = (s: Pick<Schedule, 'days' | 'start' | 'end' | 'minutes'>): string =>
  `${formatDays(s.days)} · ${minToTime(s.start)}–${minToTime(s.end)} · a ${s.minutes} min`

export interface ZonedParts {
  day: number // 0 = lunes … 6 = domingo
  minute: number // minutos desde las 00:00
  date: string // AAAA-MM-DD
}

const WEEKDAY: Record<string, number> = { Mon: 0, Tue: 1, Wed: 2, Thu: 3, Fri: 4, Sat: 5, Sun: 6 }
const formatters = new Map<string, Intl.DateTimeFormat>()

// Día de la semana, minuto y fecha de `at` en la hora local de `tz` (con su horario de verano).
export function zonedParts(at: Date, tz: string = SCHEDULE_TZ): ZonedParts {
  let fmt = formatters.get(tz)
  if (!fmt) {
    fmt = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      hourCycle: 'h23',
      weekday: 'short',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    })
    formatters.set(tz, fmt)
  }
  const p: Record<string, string> = {}
  for (const { type, value } of fmt.formatToParts(at)) p[type] = value
  return {
    day: WEEKDAY[p.weekday] ?? 0,
    minute: (Number(p.hour) % 24) * 60 + Number(p.minute),
    date: `${p.year}-${p.month}-${p.day}`,
  }
}

type WindowFields = Pick<Schedule, 'days' | 'start' | 'end' | 'tz' | 'lastFiredOn'>

// La ventana [start, end) está abierta en `at` (día y hora locales de su tz), sin mirar si ya avisó.
export function windowOpen(s: Omit<WindowFields, 'lastFiredOn'>, at: Date): boolean {
  const { day, minute } = zonedParts(at, s.tz)
  return hasDay(s.days, day) && minute >= s.start && minute < s.end
}

// Ya avisó el día local de `at`.
export const firedToday = (s: Pick<Schedule, 'tz' | 'lastFiredOn'>, at: Date): boolean =>
  s.lastFiredOn !== null && s.lastFiredOn >= zonedParts(at, s.tz).date

// El servidor lo está vigilando ahora: ventana abierta y aún no ha avisado hoy (push_schedule_active).
export const windowActive = (s: WindowFields, at: Date): boolean => windowOpen(s, at) && !firedToday(s, at)

// Franja por defecto al crear uno: desde la próxima hora en punto de 5 min, durante 30 min.
export function defaultWindow(at: Date): { start: number; end: number } {
  const { minute } = zonedParts(at)
  const start = Math.min(Math.ceil(minute / 5) * 5, 23 * 60 + 25)
  return { start, end: start + 30 }
}

const isInt = (v: unknown, min: number, max: number): v is number => typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max

// Una zona desconocida haría fallar Intl al pintar la lista: se usa la de Madrid.
function validTz(tz: unknown): string {
  if (typeof tz !== 'string' || !tz) return SCHEDULE_TZ
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz })
    return tz
  } catch {
    return SCHEDULE_TZ
  }
}

// Fila devuelta por push_schedule_list; null si no tiene la forma esperada.
export function parseScheduleRow(raw: unknown): Schedule | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  if (typeof r.id !== 'string' || !r.id || !isStopId(r.stop_id) || typeof r.line !== 'string' || !r.line) return null
  if (!isInt(r.minutes, SCHEDULE_MINUTES.min, SCHEDULE_MINUTES.max) || !isInt(r.days, 1, ALL_DAYS)) return null
  if (!isInt(r.start_min, 0, 24 * 60 - 1) || !isInt(r.end_min, 1, 24 * 60) || r.end_min <= r.start_min) return null
  const last = typeof r.last_fired_on === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(r.last_fired_on) ? r.last_fired_on : null
  return {
    id: r.id,
    stopId: r.stop_id,
    stopName: typeof r.stop_name === 'string' ? r.stop_name : '',
    line: r.line,
    minutes: r.minutes,
    days: r.days,
    start: r.start_min,
    end: r.end_min,
    tz: validTz(r.tz),
    lastFiredOn: last,
  }
}
