import { describe, expect, it } from 'vitest'
import { NEAR_M, contextualOrder, keepOrder, slotAt } from './contextual'
import type { Fav, LatLon } from './types'

const f = (id: string, extra: Partial<Fav> = {}): Fav => ({ id, name: `Parada ${id}`, lines: [], ...extra })
const at = (h: number, m = 0) => new Date(2026, 11, 16, h, m)
const ids = (r: { fav: Fav }[]) => r.map((x) => x.fav.id)

// ~111 m por cada 0.001º de latitud
const me: LatLon = { lat: 40.4168, lon: -3.7038 }
const north = (m: number): LatLon => ({ lat: me.lat + m / 111195, lon: me.lon })

describe('slotAt', () => {
  it('bordes de las franjas', () => {
    expect(slotAt(at(5, 59))).toBe('night')
    expect(slotAt(at(6))).toBe('morning')
    expect(slotAt(at(11, 59))).toBe('morning')
    expect(slotAt(at(12))).toBe('afternoon')
    expect(slotAt(at(19, 59))).toBe('afternoon')
    expect(slotAt(at(20))).toBe('night')
    expect(slotAt(at(0))).toBe('night')
    expect(slotAt(at(3, 30))).toBe('night')
  })
})

describe('contextualOrder', () => {
  const favs = [f('1'), f('2'), f('3'), f('4')]

  it('sin contexto: el orden del usuario, sin destacados', () => {
    const r = contextualOrder(favs, { now: at(10) })
    expect(ids(r)).toEqual(['1', '2', '3', '4'])
    expect(r.every((x) => !x.reason)).toBe(true)
  })

  it('no modifica la lista recibida', () => {
    const list = [f('1'), f('2', { slots: ['morning'] })]
    contextualOrder(list, { now: at(10) })
    expect(list.map((x) => x.id)).toEqual(['1', '2'])
  })

  it('cercanía: primero los cercanos, del más próximo al más lejano', () => {
    const coords = new Map([['2', north(300)], ['3', north(50)], ['4', north(NEAR_M + 50)]])
    const r = contextualOrder(favs, { now: at(10), pos: me, coords })
    expect(ids(r)).toEqual(['3', '2', '1', '4'])
    expect(r[0].reason).toEqual({ kind: 'near', dist: expect.closeTo(50, 0) })
    expect(r[1].reason?.kind).toBe('near')
    expect(r[2].reason).toBeUndefined()
    expect(r[3].reason).toBeUndefined()
  })

  it('a NEAR_M justos cuenta como cerca', () => {
    const coords = new Map([['4', north(NEAR_M - 0.5)]])
    expect(ids(contextualOrder(favs, { now: at(10), pos: me, coords }))[0]).toBe('4')
  })

  it('sin posición las coordenadas no cuentan', () => {
    const coords = new Map([['4', north(10)]])
    expect(ids(contextualOrder(favs, { now: at(10), coords }))).toEqual(['1', '2', '3', '4'])
  })

  it('franjas: los de la franja actual van arriba en el orden del usuario', () => {
    const list = [f('1'), f('2', { slots: ['night'] }), f('3', { slots: ['morning'] }), f('4', { slots: ['morning', 'night'] })]
    const cases: [Date, string[]][] = [
      [at(6), ['3', '4', '1', '2']],
      [at(11, 59), ['3', '4', '1', '2']],
      [at(12), ['1', '2', '3', '4']],
      [at(20), ['2', '4', '1', '3']],
      [at(2), ['2', '4', '1', '3']],
      [at(5, 59), ['2', '4', '1', '3']],
    ]
    for (const [now, order] of cases) expect(ids(contextualOrder(list, { now }))).toEqual(order)
    expect(contextualOrder(list, { now: at(7) })[0].reason).toEqual({ kind: 'slot', slot: 'morning' })
  })

  it('cerca + franja: cercanos, luego franja, luego el resto; uno que es ambas cosas cuenta como cercano', () => {
    const list = [f('1'), f('2', { slots: ['morning'] }), f('3'), f('4', { slots: ['morning'] }), f('5')]
    const coords = new Map([['3', north(200)], ['4', north(100)]])
    const r = contextualOrder(list, { now: at(8), pos: me, coords })
    expect(ids(r)).toEqual(['4', '3', '2', '1', '5'])
    expect(r.map((x) => x.reason?.kind)).toEqual(['near', 'near', 'slot', undefined, undefined])
  })

  it('favoritos sin coordenadas: siguen su orden y pueden destacarse por franja', () => {
    const list = [f('1'), f('2', { slots: ['afternoon'] }), f('3')]
    const coords = new Map([['3', north(30)]])
    expect(ids(contextualOrder(list, { now: at(15), pos: me, coords }))).toEqual(['3', '2', '1'])
    expect(ids(contextualOrder(list, { now: at(15), pos: me, coords: new Map() }))).toEqual(['2', '1', '3'])
  })

  it('franjas mal formadas (datos locales antiguos) se ignoran', () => {
    const list = [f('1'), { ...f('2'), slots: 'morning' } as unknown as Fav]
    expect(ids(contextualOrder(list, { now: at(8) }))).toEqual(['1', '2'])
  })
})

describe('keepOrder', () => {
  it('conserva el orden anterior con los datos nuevos; quita lo borrado y añade lo nuevo al final', () => {
    const prev = [{ fav: f('3'), reason: { kind: 'near' as const, dist: 10 } }, { fav: f('1') }, { fav: f('2') }]
    const next = [{ fav: f('1', { alias: 'Casa' }) }, { fav: f('4') }, { fav: f('3') }]
    const r = keepOrder(prev, next)
    expect(ids(r)).toEqual(['3', '1', '4'])
    expect(r[0].reason?.kind).toBe('near')
    expect(r[1].fav.alias).toBe('Casa')
  })
})
