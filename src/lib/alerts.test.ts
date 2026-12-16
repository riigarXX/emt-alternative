import { describe, expect, it } from 'vitest'
import { isStopId, parseAlert } from './alerts'

describe('isStopId', () => {
  it('de 1 a 6 dígitos', () => {
    for (const v of ['1', '123', '999999']) expect(isStopId(v)).toBe(true)
  })

  it('rechaza lo demás', () => {
    for (const v of ['', '1234567', '12a', ' 12', '-1', 12, null, undefined]) expect(isStopId(v)).toBe(false)
  })
})

describe('parseAlert', () => {
  const ok = { stopId: '72', stopName: 'Cibeles', line: '27', minutes: 3, at: 1000 }

  it('acepta un aviso bien formado', () => {
    expect(parseAlert(ok)).toEqual({ ...ok, push: false })
    expect(parseAlert({ ...ok, push: true })?.push).toBe(true)
  })

  it('push solo cuenta si es exactamente true', () => {
    expect(parseAlert({ ...ok, push: 'true' })?.push).toBe(false)
  })

  it('completa el nombre de la parada y quita campos extra', () => {
    expect(parseAlert({ ...ok, stopName: 5, extra: 'x' })).toEqual({ ...ok, stopName: '', push: false })
  })

  it('rechaza lo mal formado', () => {
    for (const raw of [
      null,
      'x',
      { ...ok, stopId: 'abc' },
      { ...ok, stopId: 72 },
      { ...ok, line: '' },
      { ...ok, line: 27 },
      { ...ok, minutes: 4 },
      { ...ok, minutes: '3' },
      { ...ok, at: NaN },
      { ...ok, at: '1000' },
    ]) {
      expect(parseAlert(raw)).toBeNull()
    }
  })
})
