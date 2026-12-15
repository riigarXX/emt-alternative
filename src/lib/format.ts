import { NO_ETA } from './logic'

export interface EtaText {
  num: string
  unit: string
  cls: '' | 'none' | 'now' | 'soon'
}

export function fmtEta(sec: number): EtaText {
  if (!Number.isFinite(sec) || sec >= NO_ETA) return { num: '—', unit: '', cls: 'none' }
  if (sec <= 30) return { num: 'Ahora', unit: '', cls: 'now' }
  const m = Math.round(sec / 60)
  if (m < 1) return { num: '<1', unit: 'min', cls: 'soon' }
  if (m > 45) return { num: '+45', unit: 'min', cls: '' }
  return { num: String(m), unit: 'min', cls: m <= 3 ? 'soon' : '' }
}

export const fmtDist = (m: number) => (!Number.isFinite(m) ? '' : m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${Math.round(m)} m`)

export type LineKind = 'night' | 'special' | 'day'
export const lineKind = (l: string): LineKind =>
  /^N/i.test(l) ? 'night' : /^(SE|E|C|F|G|U)/i.test(l) && /[A-Za-z]/.test(l) ? 'special' : 'day'

export const ago = (t: number, now: number) => {
  const s = Math.max(0, Math.round((now - t) / 1000))
  return s < 5 ? 'ahora mismo' : s < 60 ? `hace ${s} s` : `hace ${Math.round(s / 60)} min`
}

export const buzz = (pattern: number | number[] = 12) => navigator.vibrate?.(pattern)
