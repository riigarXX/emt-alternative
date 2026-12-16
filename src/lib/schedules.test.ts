import { describe, expect, it } from 'vitest'
import {
  ALL_DAYS,
  WEEKDAYS,
  daysToMask,
  defaultWindow,
  firedToday,
  formatDays,
  formatSchedule,
  maskToDays,
  minToTime,
  parseScheduleRow,
  timeToMin,
  toggleDay,
  validateSchedule,
  windowActive,
  windowOpen,
  zonedParts,
} from './schedules'
import type { Schedule } from './types'

const sched = (extra: Partial<Schedule> = {}): Schedule => ({
  id: 'a',
  stopId: '72',
  stopName: 'Cibeles',
  line: '27',
  minutes: 5,
  days: WEEKDAYS,
  start: 8 * 60,
  end: 8 * 60 + 30,
  tz: 'Europe/Madrid',
  lastFiredOn: null,
  ...extra,
})

describe('máscara de días', () => {
  it('ida y vuelta', () => {
    expect(daysToMask([0, 1, 2, 3, 4])).toBe(WEEKDAYS)
    expect(daysToMask([0, 1, 2, 3, 4, 5, 6])).toBe(ALL_DAYS)
    expect(daysToMask([5, 6])).toBe(0b1100000)
    expect(maskToDays(WEEKDAYS)).toEqual([0, 1, 2, 3, 4])
    expect(maskToDays(0)).toEqual([])
    expect(daysToMask(maskToDays(0b1010101))).toBe(0b1010101)
  })

  it('ignora días fuera de rango', () => {
    expect(daysToMask([-1, 7, 1.5, 2])).toBe(0b100)
  })

  it('toggleDay', () => {
    expect(toggleDay(WEEKDAYS, 5)).toBe(0b0111111)
    expect(toggleDay(WEEKDAYS, 0)).toBe(0b0011110)
  })
})

describe('horas', () => {
  it('timeToMin', () => {
    expect(timeToMin('00:00')).toBe(0)
    expect(timeToMin('08:30')).toBe(510)
    expect(timeToMin('23:59')).toBe(1439)
    expect(timeToMin('08:30:15')).toBe(510)
    expect(timeToMin('24:00')).toBeNull()
    expect(timeToMin('8:30')).toBeNull()
    expect(timeToMin('')).toBeNull()
  })

  it('minToTime', () => {
    expect(minToTime(0)).toBe('00:00')
    expect(minToTime(510)).toBe('08:30')
    expect(minToTime(1439)).toBe('23:59')
  })
})

describe('validateSchedule', () => {
  const ok = { days: WEEKDAYS, start: 480, end: 510, minutes: 5 }

  it('acepta un horario válido y los bordes', () => {
    expect(validateSchedule(ok)).toBeNull()
    expect(validateSchedule({ ...ok, start: 480, end: 660 })).toBeNull() // 3 h justas
    expect(validateSchedule({ ...ok, minutes: 1 })).toBeNull()
    expect(validateSchedule({ ...ok, minutes: 30 })).toBeNull()
    expect(validateSchedule({ ...ok, start: 1380, end: 1439 })).toBeNull()
  })

  it('rechaza lo inválido', () => {
    expect(validateSchedule({ ...ok, days: 0 })).toMatch(/día/)
    expect(validateSchedule({ ...ok, days: 128 })).toMatch(/día/)
    expect(validateSchedule({ ...ok, start: null })).toMatch(/hora/)
    expect(validateSchedule({ ...ok, end: 480 })).toMatch(/posterior/)
    expect(validateSchedule({ ...ok, start: 1410, end: 30 })).toMatch(/posterior/) // cruza medianoche
    expect(validateSchedule({ ...ok, end: 661 })).toMatch(/3 horas/)
    expect(validateSchedule({ ...ok, minutes: 0 })).toMatch(/Minutos/)
    expect(validateSchedule({ ...ok, minutes: 31 })).toMatch(/Minutos/)
    expect(validateSchedule({ ...ok, minutes: 2.5 })).toMatch(/Minutos/)
  })
})

describe('formato', () => {
  it('formatDays', () => {
    expect(formatDays(ALL_DAYS)).toBe('Todos los días')
    expect(formatDays(WEEKDAYS)).toBe('L–V')
    expect(formatDays(0b1100000)).toBe('S, D')
    expect(formatDays(0b1110000)).toBe('V–D')
    expect(formatDays(0b0010101)).toBe('L, X, V')
    expect(formatDays(0b0100111)).toBe('L–X, S')
    expect(formatDays(0b0000100)).toBe('X')
  })

  it('formatSchedule', () => {
    expect(formatSchedule(sched())).toBe('L–V · 08:00–08:30 · a 5 min')
  })
})

describe('zonedParts', () => {
  it('hora de Madrid en invierno (UTC+1) y verano (UTC+2)', () => {
    expect(zonedParts(new Date('2026-12-16T07:30:00Z'))).toEqual({ day: 2, minute: 8 * 60 + 30, date: '2026-12-16' })
    expect(zonedParts(new Date('2026-07-15T06:30:00Z'))).toEqual({ day: 2, minute: 8 * 60 + 30, date: '2026-07-15' })
  })

  it('en Madrid ya es otro día que en UTC', () => {
    // martes 15 a las 23:30 UTC = miércoles 16 a las 00:30 en Madrid
    expect(zonedParts(new Date('2026-12-15T23:30:00Z'))).toEqual({ day: 2, minute: 30, date: '2026-12-16' })
    // domingo 20 a las 23:10 UTC = lunes 21 a las 00:10
    expect(zonedParts(new Date('2026-12-20T23:10:00Z')).day).toBe(0)
  })
})

describe('windowActive', () => {
  // miércoles 16/12/2026; Madrid = UTC+1
  const madrid = (hh: number, mm: number) => new Date(Date.UTC(2026, 11, 16, hh - 1, mm))

  it('bordes de la ventana [inicio, fin)', () => {
    const s = sched()
    expect(windowActive(s, madrid(7, 59))).toBe(false)
    expect(windowActive(s, madrid(8, 0))).toBe(true)
    expect(windowActive(s, madrid(8, 29))).toBe(true)
    expect(windowActive(s, madrid(8, 30))).toBe(false)
  })

  it('solo los días elegidos', () => {
    expect(windowActive(sched({ days: 0b0000100 }), madrid(8, 10))).toBe(true) // miércoles
    expect(windowActive(sched({ days: 0b1100000 }), madrid(8, 10))).toBe(false) // fin de semana
  })

  it('usa el día de Madrid aunque en UTC sea otro', () => {
    // 00:00–01:00 de los miércoles: a las 23:30 UTC del martes ya es miércoles en Madrid
    const s = sched({ days: 0b0000100, start: 0, end: 60 })
    expect(windowActive(s, new Date('2026-12-15T23:30:00Z'))).toBe(true)
    // solo martes: en Madrid ya no es martes
    expect(windowActive({ ...s, days: 0b0000010 }, new Date('2026-12-15T23:30:00Z'))).toBe(false)
  })

  it('una vez avisado, no vuelve a estar activo ese día local', () => {
    const at = madrid(8, 10)
    expect(windowActive(sched({ lastFiredOn: '2026-12-16' }), at)).toBe(false)
    expect(windowOpen(sched({ lastFiredOn: '2026-12-16' }), at)).toBe(true)
    expect(firedToday(sched({ lastFiredOn: '2026-12-16' }), at)).toBe(true)
    expect(windowActive(sched({ lastFiredOn: '2026-12-15' }), at)).toBe(true)
  })

  it('avisado "ayer" en UTC pero hoy en Madrid cuenta como hoy', () => {
    // a las 00:30 de Madrid (23:30 UTC del día anterior) la fecha local ya es la del miércoles
    const s = sched({ days: ALL_DAYS, start: 0, end: 60, lastFiredOn: '2026-12-16' })
    expect(windowActive(s, new Date('2026-12-15T23:30:00Z'))).toBe(false)
  })

  it('cambio de hora de marzo: 08:30 local es 06:30 UTC tras el cambio', () => {
    // domingo 29/03/2026: a las 02:00 pasan a ser las 03:00
    const s = sched({ days: ALL_DAYS })
    expect(windowActive(s, new Date('2026-03-29T06:15:00Z'))).toBe(true) // 08:15 CEST
    expect(windowActive(s, new Date('2026-03-29T07:15:00Z'))).toBe(false) // 09:15 CEST
    expect(windowActive(s, new Date('2026-03-28T07:15:00Z'))).toBe(true) // sábado 08:15 CET
    expect(zonedParts(new Date('2026-03-29T01:00:00Z')).minute).toBe(3 * 60)
  })

  it('cambio de hora de octubre: 08:30 local es 07:30 UTC tras el cambio', () => {
    // domingo 25/10/2026: a las 03:00 vuelven a ser las 02:00
    const s = sched({ days: ALL_DAYS })
    expect(windowActive(s, new Date('2026-10-25T07:15:00Z'))).toBe(true) // 08:15 CET
    expect(windowActive(s, new Date('2026-10-25T06:15:00Z'))).toBe(false) // 07:15 CET
    expect(windowActive(s, new Date('2026-10-24T06:15:00Z'))).toBe(true) // sábado 08:15 CEST
  })
})

describe('defaultWindow', () => {
  it('redondea al siguiente múltiplo de 5 y dura 30 min', () => {
    expect(defaultWindow(new Date('2026-12-16T07:02:00Z'))).toEqual({ start: 8 * 60 + 5, end: 8 * 60 + 35 })
    expect(defaultWindow(new Date('2026-12-16T07:00:00Z'))).toEqual({ start: 8 * 60, end: 8 * 60 + 30 })
  })

  it('a última hora no pasa de medianoche', () => {
    const w = defaultWindow(new Date('2026-12-16T22:50:00Z')) // 23:50
    expect(w.end).toBeLessThan(24 * 60)
    expect(validateSchedule({ days: ALL_DAYS, minutes: 3, ...w })).toBeNull()
  })
})

describe('parseScheduleRow', () => {
  const row = {
    id: 'uuid-1',
    stop_id: '72',
    stop_name: 'Cibeles',
    line: '27',
    minutes: 5,
    days: 31,
    start_min: 480,
    end_min: 510,
    tz: 'Europe/Madrid',
    last_fired_on: '2026-12-15',
  }

  it('convierte una fila válida', () => {
    expect(parseScheduleRow(row)).toEqual(sched({ id: 'uuid-1', lastFiredOn: '2026-12-15' }))
  })

  it('valores por defecto tolerantes', () => {
    const r = parseScheduleRow({ ...row, stop_name: null, tz: 'No/Existe', last_fired_on: null })
    expect(r).toMatchObject({ stopName: '', tz: 'Europe/Madrid', lastFiredOn: null })
  })

  it('rechaza filas mal formadas', () => {
    expect(parseScheduleRow(null)).toBeNull()
    expect(parseScheduleRow({ ...row, id: '' })).toBeNull()
    expect(parseScheduleRow({ ...row, stop_id: 'x' })).toBeNull()
    expect(parseScheduleRow({ ...row, minutes: 0 })).toBeNull()
    expect(parseScheduleRow({ ...row, days: 0 })).toBeNull()
    expect(parseScheduleRow({ ...row, end_min: 480 })).toBeNull()
    expect(parseScheduleRow({ ...row, start_min: '480' })).toBeNull()
  })
})
