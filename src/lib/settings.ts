// Ajustes de la cuenta (solo con sesión de Google): se guardan en public.user_settings y se aplican
// al documento como atributos de <html>, que es lo que lee el CSS.

// 'manual': el orden en que se guardaron (con los destacados de contextualOrder arriba).
export type FavOrder = 'manual' | 'distance' | 'alpha'
export type TextSize = 100 | 115 | 130 | 150
export type Theme = 'tinta' | 'papel' | 'contraste'
export type BusStyle = '3d' | 'flat'

export interface Settings {
  favOrder: FavOrder
  textSize: TextSize
  theme: Theme
  bus: BusStyle
}

export const DEFAULT_SETTINGS: Readonly<Settings> = Object.freeze({ favOrder: 'manual', textSize: 100, theme: 'tinta', bus: '3d' })

export const FAV_ORDERS: readonly FavOrder[] = ['manual', 'distance', 'alpha']
export const TEXT_SIZES: readonly TextSize[] = [100, 115, 130, 150]
export const THEMES: readonly Theme[] = ['tinta', 'papel', 'contraste']
export const BUS_STYLES: readonly BusStyle[] = ['3d', 'flat']

// Color de la barra del sistema por tema (<meta name="theme-color">) y esquema de controles nativos.
export const THEME_COLOR: Record<Theme, string> = { tinta: '#0b0b0b', papel: '#f4efe6', contraste: '#000000' }
const COLOR_SCHEME: Record<Theme, 'dark' | 'light'> = { tinta: 'dark', papel: 'light', contraste: 'dark' }

const pick = <T>(allowed: readonly T[], v: unknown, fallback: T): T => (allowed.includes(v as T) ? (v as T) : fallback)

// Lo que llega de la nube o de localStorage no es fiable: cada campo desconocido vuelve a su valor por defecto.
export function parseSettings(raw: unknown): Settings {
  const o = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {}
  return {
    favOrder: pick(FAV_ORDERS, o.favOrder, DEFAULT_SETTINGS.favOrder),
    textSize: pick(TEXT_SIZES, o.textSize, DEFAULT_SETTINGS.textSize),
    theme: pick(THEMES, o.theme, DEFAULT_SETTINGS.theme),
    bus: pick(BUS_STYLES, o.bus, DEFAULT_SETTINGS.bus),
  }
}

export const sameSettings = (a: Settings, b: Settings) =>
  a.favOrder === b.favOrder && a.textSize === b.textSize && a.theme === b.theme && a.bus === b.bus

/*
 * Caché local del último usuario con sesión, para aplicar tema y letra al arrancar sin parpadeo.
 * El script en línea de index.html lee esta misma clave y estos mismos campos: si cambian, cámbialo allí.
 * `dirty`: hay cambios que aún no han llegado a la cuenta.
 */
export const SETTINGS_KEY = 'bus.settings'

export interface SettingsCache {
  uid: string
  settings: Settings
  dirty: boolean
}

export function parseCache(raw: unknown): SettingsCache | null {
  if (!raw || typeof raw !== 'object') return null
  const { uid, settings, dirty } = raw as Record<string, unknown>
  if (typeof uid !== 'string' || !uid) return null
  return { uid, settings: parseSettings(settings), dirty: dirty === true }
}

export function readCache(): SettingsCache | null {
  try {
    return parseCache(JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? 'null'))
  } catch {
    return null
  }
}

export function writeCache(c: SettingsCache | null) {
  try {
    if (c) localStorage.setItem(SETTINGS_KEY, JSON.stringify(c))
    else localStorage.removeItem(SETTINGS_KEY)
  } catch {
    // almacenamiento lleno o bloqueado: solo se pierde el arranque sin parpadeo
  }
}

// Los valores por defecto no ponen atributo: el CSS base es el de tinta al 100 %.
export function applySettings(s: Settings, doc: Document = document) {
  const root = doc.documentElement
  if (s.theme === DEFAULT_SETTINGS.theme) root.removeAttribute('data-theme')
  else root.setAttribute('data-theme', s.theme)
  if (s.textSize === DEFAULT_SETTINGS.textSize) root.removeAttribute('data-text')
  else root.setAttribute('data-text', String(s.textSize))
  doc.querySelector('meta[name="theme-color"]')?.setAttribute('content', THEME_COLOR[s.theme])
  doc.querySelector('meta[name="color-scheme"]')?.setAttribute('content', COLOR_SCHEME[s.theme])
}
