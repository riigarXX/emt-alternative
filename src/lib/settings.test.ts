import { describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS, THEME_COLOR, applySettings, parseCache, parseSettings, sameSettings, type Settings } from './settings'

describe('parseSettings', () => {
  it('sin datos: valores por defecto', () => {
    for (const v of [undefined, null, 3, 'x', [], {}]) expect(parseSettings(v)).toEqual(DEFAULT_SETTINGS)
  })

  it('acepta los valores conocidos', () => {
    const s: Settings = { favOrder: 'distance', textSize: 130, theme: 'papel', bus: 'flat' }
    expect(parseSettings(s)).toEqual(s)
  })

  it('cada valor desconocido vuelve a su valor por defecto sin tocar los demás', () => {
    expect(parseSettings({ favOrder: 'random', textSize: '130', theme: 'contraste', bus: 2, extra: true })).toEqual({
      ...DEFAULT_SETTINGS,
      theme: 'contraste',
    })
    expect(parseSettings({ textSize: 120 }).textSize).toBe(100)
  })

  it('no devuelve el objeto por defecto compartido', () => {
    const s = parseSettings(null)
    s.theme = 'papel'
    expect(DEFAULT_SETTINGS.theme).toBe('tinta')
  })
})

describe('sameSettings', () => {
  it('compara campo a campo', () => {
    expect(sameSettings(parseSettings({}), DEFAULT_SETTINGS)).toBe(true)
    expect(sameSettings({ ...DEFAULT_SETTINGS, bus: 'flat' }, DEFAULT_SETTINGS)).toBe(false)
  })
})

describe('parseCache', () => {
  it('necesita un usuario', () => {
    expect(parseCache(null)).toBeNull()
    expect(parseCache({ settings: {} })).toBeNull()
    expect(parseCache({ uid: '', settings: {} })).toBeNull()
  })

  it('limpia los ajustes y el indicador de pendientes', () => {
    expect(parseCache({ uid: 'u1', settings: { theme: 'papel', textSize: 999 }, dirty: 'yes' })).toEqual({
      uid: 'u1',
      settings: { ...DEFAULT_SETTINGS, theme: 'papel' },
      dirty: false,
    })
    expect(parseCache({ uid: 'u1', settings: {}, dirty: true })?.dirty).toBe(true)
  })
})

// Documento mínimo: solo lo que usa applySettings.
function fakeDoc() {
  const attrs = new Map<string, string>()
  const metas: Record<string, string> = { 'theme-color': '#0b0b0b', 'color-scheme': 'dark' }
  const doc = {
    documentElement: {
      setAttribute: (k: string, v: string) => attrs.set(k, v),
      removeAttribute: (k: string) => attrs.delete(k),
    },
    querySelector: (sel: string) => {
      const name = /name="([^"]+)"/.exec(sel)?.[1] ?? ''
      return name in metas ? { setAttribute: (_k: string, v: string) => { metas[name] = v } } : null
    },
  }
  return { doc: doc as unknown as Document, attrs, metas }
}

describe('applySettings', () => {
  it('pone los atributos de tema y letra y el color de la barra', () => {
    const { doc, attrs, metas } = fakeDoc()
    applySettings({ ...DEFAULT_SETTINGS, theme: 'papel', textSize: 150 }, doc)
    expect(attrs.get('data-theme')).toBe('papel')
    expect(attrs.get('data-text')).toBe('150')
    expect(metas['theme-color']).toBe(THEME_COLOR.papel)
    expect(metas['color-scheme']).toBe('light')
  })

  it('los valores por defecto quitan los atributos', () => {
    const { doc, attrs, metas } = fakeDoc()
    applySettings({ ...DEFAULT_SETTINGS, theme: 'contraste', textSize: 115 }, doc)
    applySettings(DEFAULT_SETTINGS, doc)
    expect(attrs.size).toBe(0)
    expect(metas['theme-color']).toBe('#0b0b0b')
    expect(metas['color-scheme']).toBe('dark')
  })
})
