import { describe, expect, it } from 'vitest'
import { MAX_ALIAS, cleanAlias, cleanOnlyLines, cleanSlots, mergeFavs, parseFavs, toStored } from './favorites'
import type { Fav } from './types'

const f = (id: string, extra: Partial<Fav> = {}): Fav => ({ id, name: `Parada ${id}`, lines: [], ...extra })

describe('cleanAlias', () => {
  it('recorta espacios y longitud', () => {
    expect(cleanAlias('  Casa  ')).toBe('Casa')
    expect(cleanAlias('x'.repeat(60))).toHaveLength(MAX_ALIAS)
    expect(cleanAlias(`${'x'.repeat(MAX_ALIAS - 1)}   y`)).toBe('x'.repeat(MAX_ALIAS - 1))
  })

  it('vacío o no texto: undefined', () => {
    for (const v of ['', '   ', undefined, null, 3, {}]) expect(cleanAlias(v)).toBeUndefined()
  })
})

describe('cleanOnlyLines', () => {
  it('solo líneas de la parada y sin repetir', () => {
    expect(cleanOnlyLines(['27', '99', '27', 5, '34'], ['27', '34'])).toEqual(['27', '34'])
  })

  it('si no se conocen las líneas de la parada acepta cualquier texto', () => {
    expect(cleanOnlyLines(['27', 3, '99'], [])).toEqual(['27', '99'])
  })

  it('vacío o no lista equivale a "todas"', () => {
    expect(cleanOnlyLines([], ['27'])).toBeUndefined()
    expect(cleanOnlyLines(['99'], ['27'])).toBeUndefined()
    expect(cleanOnlyLines('27', ['27'])).toBeUndefined()
  })
})

describe('cleanSlots', () => {
  it('solo franjas conocidas, sin repetir y en orden del día', () => {
    expect(cleanSlots(['night', 'tarde', 'morning', 'night', 3, null])).toEqual(['morning', 'night'])
  })

  it('vacío o no lista: undefined', () => {
    for (const v of [[], ['x'], 'morning', undefined, null, {}]) expect(cleanSlots(v)).toBeUndefined()
  })
})

describe('parseFavs', () => {
  it('lo que no es una lista da vacío', () => {
    expect(parseFavs(null)).toEqual([])
    expect(parseFavs({ id: '1' })).toEqual([])
  })

  it('descarta entradas mal formadas y repetidas', () => {
    const raw = [null, 'x', { id: '' }, { id: 1 }, { id: '1', name: 'Sol' }, { id: '1', name: 'Otra' }]
    expect(parseFavs(raw)).toEqual([{ id: '1', name: 'Sol', lines: [] }])
  })

  it('conserva las franjas válidas y omite las vacías o desconocidas', () => {
    const raw = [
      { id: '1', name: 'Sol', slots: ['night', 'morning', 'lunes'] },
      { id: '2', name: 'Ópera', slots: [] },
      { id: '3', name: 'Callao', slots: 'morning' },
    ]
    expect(parseFavs(raw)).toEqual([
      { id: '1', name: 'Sol', lines: [], slots: ['morning', 'night'] },
      { id: '2', name: 'Ópera', lines: [] },
      { id: '3', name: 'Callao', lines: [] },
    ])
  })

  it('limpia alias y líneas elegidas, y omite los opcionales vacíos', () => {
    const raw = [
      { id: '1', name: 'Sol', lines: ['27', 3, '34'], alias: '  Casa ', onlyLines: ['34', '99'], lat: 40 },
      { id: '2', name: 'Ópera', lines: ['5'], alias: '   ', onlyLines: [] },
    ]
    expect(parseFavs(raw)).toEqual([
      { id: '1', name: 'Sol', lines: ['27', '34'], alias: 'Casa', onlyLines: ['34'] },
      { id: '2', name: 'Ópera', lines: ['5'] },
    ])
  })
})

describe('mergeFavs', () => {
  it('nube primero en su orden y detrás los locales que falten, sin duplicados', () => {
    const remote = [f('3'), f('1')]
    const local = [f('1', { alias: 'local' }), f('2'), f('4')]
    const r = mergeFavs(remote, local)
    expect(r.map((x) => x.id)).toEqual(['3', '1', '2', '4'])
    expect(r[1].alias).toBeUndefined()
  })

  it('con una de las dos vacía devuelve la otra', () => {
    expect(mergeFavs([], [f('1')])).toEqual([f('1')])
    expect(mergeFavs([f('1')], [])).toEqual([f('1')])
  })
})

describe('toStored', () => {
  it('solo los campos del favorito, sin opcionales vacíos', () => {
    const fav = { ...f('1', { lines: ['27'], alias: 'Casa', onlyLines: ['27'] }), lat: 40, lon: -3, dist: 5 }
    expect(toStored([fav, f('2', { alias: '', onlyLines: [] })])).toEqual([
      { id: '1', name: 'Parada 1', lines: ['27'], alias: 'Casa', onlyLines: ['27'] },
      { id: '2', name: 'Parada 2', lines: [] },
    ])
  })

  it('las franjas viajan a la nube y vuelven igual', () => {
    const favs = [f('1', { slots: ['afternoon'] }), f('2', { slots: [] })]
    const stored = toStored(favs)
    expect(stored).toEqual([{ id: '1', name: 'Parada 1', lines: [], slots: ['afternoon'] }, { id: '2', name: 'Parada 2', lines: [] }])
    expect(parseFavs(JSON.parse(JSON.stringify(stored)))).toEqual(stored)
  })

  it('líneas ausentes pasan a lista vacía', () => {
    expect(toStored([{ id: '1', name: 'x' } as Fav])[0].lines).toEqual([])
  })
})
