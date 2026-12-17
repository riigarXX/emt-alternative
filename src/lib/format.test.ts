import { describe, expect, it } from 'vitest'
import { ago, clockSpeech, fmtClock, fmtDay, fmtDist, fmtEta, fmtPeriod, lineKind } from './format'
import { NO_ETA } from './logic'

// Fechas en hora local: así los tests no dependen de la zona horaria de la máquina.
const at = (y: number, m: number, d: number, h = 12) => new Date(y, m - 1, d, h).getTime()
const NOW = at(2026, 12, 16, 10)

describe('fmtEta', () => {
  it('sin estimación', () => {
    expect(fmtEta(NO_ETA)).toEqual({ num: '—', unit: '', cls: 'none' })
    expect(fmtEta(NaN).cls).toBe('none')
    expect(fmtEta(Infinity).cls).toBe('none')
  })

  it('"Ahora" hasta 30 s (y con valores negativos)', () => {
    expect(fmtEta(30)).toEqual({ num: 'Ahora', unit: '', cls: 'now' })
    expect(fmtEta(0).num).toBe('Ahora')
    expect(fmtEta(-5).num).toBe('Ahora')
  })

  it('minutos redondeados, "soon" hasta 3 min', () => {
    expect(fmtEta(180)).toEqual({ num: '3', unit: 'min', cls: 'soon' })
    expect(fmtEta(210)).toEqual({ num: '4', unit: 'min', cls: '' })
  })

  it('bordes entre "Ahora", "<1 min" y minutos', () => {
    expect(fmtEta(30)).toEqual({ num: 'Ahora', unit: '', cls: 'now' })
    expect(fmtEta(31)).toEqual({ num: '<1', unit: 'min', cls: 'soon' })
    expect(fmtEta(59)).toEqual({ num: '<1', unit: 'min', cls: 'soon' })
    expect(fmtEta(60)).toEqual({ num: '1', unit: 'min', cls: 'soon' })
    expect(fmtEta(89)).toEqual({ num: '1', unit: 'min', cls: 'soon' })
    expect(fmtEta(90)).toEqual({ num: '2', unit: 'min', cls: 'soon' })
  })

  it('a partir de 46 min muestra "+45"', () => {
    expect(fmtEta(45 * 60)).toEqual({ num: '45', unit: 'min', cls: '' })
    expect(fmtEta(45 * 60 + 31)).toEqual({ num: '+45', unit: 'min', cls: '' })
  })
})

describe('fmtDist', () => {
  it('metros por debajo de 1 km y km con un decimal por encima', () => {
    expect(fmtDist(0)).toBe('0 m')
    expect(fmtDist(123.4)).toBe('123 m')
    expect(fmtDist(999)).toBe('999 m')
    expect(fmtDist(1000)).toBe('1.0 km')
    expect(fmtDist(2340)).toBe('2.3 km')
  })

  it('vacío si no es un número', () => {
    expect(fmtDist(NaN)).toBe('')
    expect(fmtDist(Infinity)).toBe('')
  })

  it('redondea a metros antes de decidir la unidad', () => {
    expect(fmtDist(999.4)).toBe('999 m')
    expect(fmtDist(999.5)).toBe('1.0 km')
    expect(fmtDist(999.6)).toBe('1.0 km')
    expect(fmtDist(999.99)).toBe('1.0 km')
  })
})

describe('lineKind', () => {
  it('nocturnas', () => {
    expect(lineKind('N26')).toBe('night')
    expect(lineKind('n1')).toBe('night')
  })

  it('especiales', () => {
    for (const l of ['SE712', 'E1', 'C1', 'C03', 'F', 'G3', 'U1', 'e2']) expect(lineKind(l)).toBe('special')
  })

  it('diurnas', () => {
    for (const l of ['27', '001', '150', 'M1', 'H1']) expect(lineKind(l)).toBe('day')
  })
})

describe('ago', () => {
  it('"ahora mismo" por debajo de 5 s y con hora futura', () => {
    expect(ago(0, 4000)).toBe('ahora mismo')
    expect(ago(10000, 0)).toBe('ahora mismo')
  })

  it('segundos hasta el minuto', () => {
    expect(ago(0, 5000)).toBe('hace 5 s')
    expect(ago(0, 59000)).toBe('hace 59 s')
  })

  it('minutos redondeados', () => {
    expect(ago(0, 60000)).toBe('hace 1 min')
    expect(ago(0, 89000)).toBe('hace 1 min')
    expect(ago(0, 90000)).toBe('hace 2 min')
  })
})

describe('fmtDay', () => {
  it('sin año si es el actual', () => {
    expect(fmtDay(at(2026, 12, 20), NOW)).toBe('20 dic')
    expect(fmtDay(at(2026, 1, 1, 0), NOW)).toBe('1 ene')
  })

  it('con año si es otro', () => {
    expect(fmtDay(at(2027, 1, 3), NOW)).toBe('3 ene 2027')
    expect(fmtDay(at(2025, 12, 31, 23), NOW)).toBe('31 dic 2025')
  })
})

describe('fmtPeriod', () => {
  it('ya empezada (o sin inicio) con fin: "hasta el"', () => {
    expect(fmtPeriod(undefined, at(2026, 12, 20), NOW)).toBe('hasta el 20 dic')
    expect(fmtPeriod(at(2026, 12, 1), at(2026, 12, 20), NOW)).toBe('hasta el 20 dic')
    expect(fmtPeriod(NOW, at(2027, 1, 5), NOW)).toBe('hasta el 5 ene 2027')
  })

  it('futura en el mismo mes: "del 18 al 20 dic"', () => {
    expect(fmtPeriod(at(2026, 12, 18), at(2026, 12, 20), NOW)).toBe('del 18 al 20 dic')
  })

  it('futura entre meses o años distintos repite el mes', () => {
    expect(fmtPeriod(at(2026, 12, 28), at(2027, 1, 3), NOW)).toBe('del 28 dic al 3 ene 2027')
    expect(fmtPeriod(at(2027, 1, 10), at(2027, 2, 2), NOW)).toBe('del 10 ene 2027 al 2 feb 2027')
  })

  it('solo inicio: "desde el"', () => {
    expect(fmtPeriod(at(2026, 12, 18), undefined, NOW)).toBe('desde el 18 dic')
    expect(fmtPeriod(at(2026, 12, 1), undefined, NOW)).toBe('desde el 1 dic')
  })

  it('sin fechas: vacío', () => {
    expect(fmtPeriod(undefined, undefined, NOW)).toBe('')
  })
})

describe('fmtClock', () => {
  it('sin estimación', () => {
    expect(fmtClock(NaN)).toBe('—')
    expect(fmtClock(NO_ETA)).toBe('—')
    expect(fmtClock(Infinity)).toBe('—')
  })

  it('"Ahora" hasta 30 s (y con valores negativos)', () => {
    expect(fmtClock(0)).toBe('Ahora')
    expect(fmtClock(30)).toBe('Ahora')
    expect(fmtClock(-3)).toBe('Ahora')
  })

  it('minutos y segundos con dos cifras', () => {
    expect(fmtClock(31)).toBe('0:31')
    expect(fmtClock(45)).toBe('0:45')
    expect(fmtClock(60)).toBe('1:00')
    expect(fmtClock(125)).toBe('2:05')
    expect(fmtClock(599.6)).toBe('10:00')
  })

  it('por encima de 45 min muestra "+45"', () => {
    expect(fmtClock(45 * 60)).toBe('45:00')
    expect(fmtClock(45 * 60 + 1)).toBe('+45')
  })
})

describe('clockSpeech', () => {
  it('vacío sin estimación', () => {
    expect(clockSpeech(NaN)).toBe('')
    expect(clockSpeech(NO_ETA)).toBe('')
  })

  it('llegando hasta 30 s', () => {
    expect(clockSpeech(30)).toBe('El autobús está llegando')
    expect(clockSpeech(0)).toBe('El autobús está llegando')
  })

  it('el mismo texto durante todo el minuto que muestra el reloj', () => {
    expect(clockSpeech(31)).toBe('Falta menos de 1 minuto')
    expect(clockSpeech(59)).toBe('Falta menos de 1 minuto')
    expect(clockSpeech(60)).toBe('Falta 1 minuto')
    expect(clockSpeech(119)).toBe('Falta 1 minuto')
    expect(clockSpeech(120)).toBe('Faltan 2 minutos')
    expect(clockSpeech(125)).toBe('Faltan 2 minutos')
  })

  it('por encima de 45 min', () => {
    expect(clockSpeech(45 * 60 + 1)).toBe('Faltan más de 45 minutos')
  })
})
