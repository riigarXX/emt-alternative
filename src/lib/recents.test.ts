import { describe, expect, it } from 'vitest'
import { MAX_RECENTS, addRecent, parseRecents } from './recents'
import type { Stop } from './types'

const s = (id: string, lines: string[] = []): Stop => ({ id, name: `Parada ${id}`, lines })

describe('parseRecents', () => {
  it('lo que no es una lista da vacío', () => {
    for (const raw of [null, undefined, 'x', 3, {}]) expect(parseRecents(raw)).toEqual([])
  })

  it('descarta entradas mal formadas', () => {
    const raw = [null, 'x', 5, {}, { id: '' }, { id: 12 }, { id: '100', name: 'Sol', lines: ['1', 2, '3'] }]
    expect(parseRecents(raw)).toEqual([{ id: '100', name: 'Sol', lines: ['1', '3'] }])
  })

  it('completa nombre y líneas ausentes y quita campos extra', () => {
    expect(parseRecents([{ id: '7', name: 3, lines: 'no', lat: 40, dist: 5 }])).toEqual([{ id: '7', name: '', lines: [] }])
  })

  it('se queda con la primera aparición de cada parada', () => {
    const r = parseRecents([{ id: '1', name: 'a' }, { id: '2' }, { id: '1', name: 'b' }])
    expect(r.map((x) => [x.id, x.name])).toEqual([['1', 'a'], ['2', '']])
  })

  it('limita a MAX_RECENTS', () => {
    const raw = Array.from({ length: 12 }, (_, i) => ({ id: String(i) }))
    expect(parseRecents(raw)).toHaveLength(MAX_RECENTS)
    expect(parseRecents(raw)[0].id).toBe('0')
  })
})

describe('addRecent', () => {
  it('añade al principio sin coordenadas ni distancia', () => {
    const nueva = { ...s('3', ['27']), lat: 40, lon: -3, dist: 10 } as Stop
    expect(addRecent([s('1'), s('2')], nueva)).toEqual([s('3', ['27']), s('1'), s('2')])
  })

  it('si ya estaba, la sube al principio sin repetirla', () => {
    expect(addRecent([s('1'), s('2'), s('3')], s('3')).map((x) => x.id)).toEqual(['3', '1', '2'])
  })

  it('líneas ausentes pasan a lista vacía', () => {
    expect(addRecent([], { id: '9', name: 'x' } as Stop)[0].lines).toEqual([])
  })

  it('no pasa de 8 y se cae la más antigua', () => {
    const list = Array.from({ length: 8 }, (_, i) => s(String(i)))
    const r = addRecent(list, s('nueva'))
    expect(r).toHaveLength(8)
    expect(r[0].id).toBe('nueva')
    expect(r.some((x) => x.id === '7')).toBe(false)
  })

  it('no modifica la lista original', () => {
    const list = [s('1')]
    addRecent(list, s('2'))
    expect(list).toEqual([s('1')])
  })
})
