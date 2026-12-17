import { NO_ETA, NOW_S } from './logic'

export interface EtaText {
  num: string
  unit: string
  cls: '' | 'none' | 'now' | 'soon'
}

export function fmtEta(sec: number): EtaText {
  if (!Number.isFinite(sec) || sec >= NO_ETA) return { num: '—', unit: '', cls: 'none' }
  if (sec <= NOW_S) return { num: 'Ahora', unit: '', cls: 'now' }
  if (sec < 60) return { num: '<1', unit: 'min', cls: 'soon' }
  const m = Math.round(sec / 60)
  if (m > 45) return { num: '+45', unit: 'min', cls: '' }
  return { num: String(m), unit: 'min', cls: m <= 3 ? 'soon' : '' }
}

// Tope de la cuenta atrás: más allá, la estimación de la EMT no merece segundos.
const MAX_CLOCK_S = 45 * 60

// Cuenta atrás a pantalla completa: "2:05", "0:45"; "Ahora" hasta 30 s y "+45" por encima de 45 min.
export function fmtClock(sec: number): string {
  if (!Number.isFinite(sec) || sec >= NO_ETA) return '—'
  if (sec <= NOW_S) return 'Ahora'
  if (sec > MAX_CLOCK_S) return '+45'
  const s = Math.round(sec)
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

// Lo que se anuncia a los lectores de pantalla: solo cambia con el minuto de fmtClock y al llegar.
export function clockSpeech(sec: number): string {
  if (!Number.isFinite(sec) || sec >= NO_ETA) return ''
  if (sec <= NOW_S) return 'El autobús está llegando'
  if (sec > MAX_CLOCK_S) return 'Faltan más de 45 minutos'
  const m = Math.floor(Math.round(sec) / 60)
  return m === 0 ? 'Falta menos de 1 minuto' : m === 1 ? 'Falta 1 minuto' : `Faltan ${m} minutos`
}

export function fmtDist(m: number): string {
  if (!Number.isFinite(m)) return ''
  const r = Math.round(m)
  return r >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${r} m`
}

export type LineKind = 'night' | 'special' | 'day'
export const lineKind = (l: string): LineKind =>
  /^N/i.test(l) ? 'night' : /^(SE|E|C|F|G|U)/i.test(l) ? 'special' : 'day'

export const ago = (t: number, now: number) => {
  const s = Math.max(0, Math.round((now - t) / 1000))
  return s < 5 ? 'ahora mismo' : s < 60 ? `hace ${s} s` : `hace ${Math.round(s / 60)} min`
}

export const buzz = (pattern: number | number[] = 12) => navigator.vibrate?.(pattern)

const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']

// "20 dic" (con el año si no es el actual).
export const fmtDay = (ms: number, now = Date.now()) => {
  const d = new Date(ms)
  const y = d.getFullYear() === new Date(now).getFullYear() ? '' : ` ${d.getFullYear()}`
  return `${d.getDate()} ${MONTHS[d.getMonth()]}${y}`
}

// Vigencia de una incidencia: "hasta el 20 dic", "del 12 al 20 dic", "desde el 12 dic"; '' si no se sabe.
export function fmtPeriod(from: number | undefined, to: number | undefined, now = Date.now()): string {
  const started = from === undefined || from <= now
  if (to !== undefined && started) return `hasta el ${fmtDay(to, now)}`
  if (to !== undefined && from !== undefined) {
    const a = new Date(from)
    const b = new Date(to)
    const sameMonth = a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth()
    return `del ${sameMonth ? a.getDate() : fmtDay(from, now)} al ${fmtDay(to, now)}`
  }
  return from !== undefined ? `desde el ${fmtDay(from, now)}` : ''
}
