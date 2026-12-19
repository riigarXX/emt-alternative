import { describe, expect, it } from 'vitest'
import { favLabel, sortByDistance, sortByName } from './favOrder'
import type { Fav, LatLon } from './types'

const f = (id: string, name: string, extra: Partial<Fav> = {}): Fav => ({ id, name, lines: [], ...extra })
const ids = (r: { id: string }[]) => r.map((x) => x.id)

// ~111 m por cada 0.001º de latitud
const me: LatLon = { lat: 40.4168, lon: -3.7038 }
const north = (m: number): LatLon => ({ lat: me.lat + m / 111195, lon: me.lon })

describe('favLabel', () => {
  it('alias, después nombre y si no el número', () => {
    expect(favLabel(f('1', 'Sol', { alias: 'Casa' }))).toBe('Casa')
    expect(favLabel(f('1', 'Sol'))).toBe('Sol')
    expect(favLabel(f('7', ''))).toBe('Parada 7')
  })
})

describe('sortByName', () => {
  it('ordena por el nombre visible (alias si lo hay)', () => {
    const favs = [f('1', 'Zurbano'), f('2', 'Atocha'), f('3', 'Sol', { alias: 'Bravo Murillo' })]
    expect(ids(sortByName(favs))).toEqual(['2', '3', '1'])
  })

  it('tildes, mayúsculas y ñ en español', () => {
    const favs = [f('1', 'Ópera'), f('2', 'oporto'), f('3', 'Nuñez'), f('4', 'Ñandú'), f('5', 'Nzz'), f('6', 'Álamo')]
    expect(ids(sortByName(favs))).toEqual(['6', '3', '5', '4', '1', '2'])
  })

  it('números en orden natural', () => {
    expect(ids(sortByName([f('1', 'Calle 10'), f('2', 'Calle 2')]))).toEqual(['2', '1'])
  })

  it('a igual nombre, por número de parada y de forma estable', () => {
    expect(ids(sortByName([f('120', 'Sol'), f('13', 'sol'), f('9', 'Sól')]))).toEqual(['9', '13', '120'])
  })

  it('no modifica la lista recibida', () => {
    const list = [f('1', 'B'), f('2', 'A')]
    sortByName(list)
    expect(ids(list)).toEqual(['1', '2'])
  })
})

describe('sortByDistance', () => {
  it('del más cercano al más lejano, con la distancia', () => {
    const coords = new Map([['1', north(900)], ['2', north(100)], ['3', north(400)]])
    const r = sortByDistance([f('1', 'A'), f('2', 'B'), f('3', 'C')], me, coords)
    expect(r.map((x) => x.fav.id)).toEqual(['2', '3', '1'])
    expect(r[0].dist).toBeCloseTo(100, -1)
  })

  it('empates de distancia: por nombre', () => {
    const coords = new Map([['1', north(200)], ['2', north(200)], ['3', north(50)]])
    const r = sortByDistance([f('1', 'Zeta'), f('2', 'Alfa'), f('3', 'Media')], me, coords)
    expect(r.map((x) => x.fav.id)).toEqual(['3', '2', '1'])
  })

  it('sin coordenadas: al final, por nombre y sin distancia', () => {
    const coords = new Map([['2', north(5000)]])
    const r = sortByDistance([f('1', 'Tirso'), f('2', 'Zurbano'), f('3', 'Ávila')], me, coords)
    expect(r.map((x) => x.fav.id)).toEqual(['2', '3', '1'])
    expect(r[1].dist).toBeUndefined()
    expect(r[2].dist).toBeUndefined()
  })

  it('sin ninguna coordenada equivale al orden alfabético', () => {
    const favs = [f('1', 'Tirso'), f('2', 'Ávila')]
    expect(sortByDistance(favs, me, new Map()).map((x) => x.fav.id)).toEqual(ids(sortByName(favs)))
  })
})
