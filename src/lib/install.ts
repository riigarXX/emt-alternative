// Invitación a instalar la app: plataforma y cuándo ofrecerla. Lógica pura: el entorno, el estado
// guardado y la hora llegan como parámetros (ver hooks/useInstallPrompt.ts para la parte del navegador).

/*
 * - standalone: ya se está usando instalada.
 * - prompt: Chromium (Android o escritorio) ha entregado `beforeinstallprompt`: hay diálogo nativo.
 * - ios-safari: Safari en iPhone/iPad; se instala a mano con Compartir → Añadir a pantalla de inicio.
 * - ios-other: Chrome, Edge, Firefox… en iOS; desde iOS 16.4 también tienen "Añadir a pantalla de
 *   inicio" en su botón Compartir, así que se invita con instrucciones adaptadas.
 * - other: escritorio sin diálogo, Chromium que aún no lo ha ofrecido, navegadores integrados en
 *   otras apps (Instagram, Facebook…) que no pueden instalar nada.
 */
export type InstallPlatform = 'standalone' | 'prompt' | 'ios-safari' | 'ios-other' | 'other'

export interface InstallEnv {
  ua: string
  maxTouchPoints: number
  standalone: boolean
  hasPrompt: boolean
}

// iPadOS se presenta como un Mac de escritorio: lo delata la pantalla táctil.
export const isIosDevice = (ua: string, maxTouchPoints: number) =>
  /iPad|iPhone|iPod/.test(ua) || (/Macintosh/.test(ua) && maxTouchPoints > 1)

const IOS_BROWSERS = /CriOS|FxiOS|EdgiOS|OPiOS|OPT\/|YaBrowser|DuckDuckGo|Brave/
const IN_APP = /FBAN|FBAV|Instagram|Line\/|GSA\/|Twitter|TikTok|musical_ly|LinkedInApp|Snapchat|Pinterest/

export function detectPlatform({ ua, maxTouchPoints, standalone, hasPrompt }: InstallEnv): InstallPlatform {
  if (standalone) return 'standalone'
  if (hasPrompt) return 'prompt'
  if (!isIosDevice(ua, maxTouchPoints) || IN_APP.test(ua)) return 'other'
  if (IOS_BROWSERS.test(ua)) return 'ios-other'
  // las vistas web integradas (WKWebView) no llevan el "Safari/" final
  return /Safari\//.test(ua) ? 'ios-safari' : 'other'
}

export const isIosPlatform = (p: InstallPlatform) => p === 'ios-safari' || p === 'ios-other'

/* ---------- estado guardado ---------- */

export interface InstallState {
  visits: number
  lastVisit: number | null
  dismissals: number
  dismissedAt: number | null
  installed: boolean
}

export const EMPTY_INSTALL: InstallState = { visits: 0, lastVisit: null, dismissals: 0, dismissedAt: null, installed: false }

const DAY = 24 * 60 * 60 * 1000
export const INSTALL_COOLDOWN_MS = 14 * DAY
export const MAX_DISMISSALS = 3
export const VISITS_FOR_OFFER = 3
// recargar o volver a la pestaña al rato no es otra visita
export const VISIT_GAP_MS = 30 * 60 * 1000

const count = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0)
const time = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null)

// localStorage puede venir de otra versión o estar manipulado.
export function parseInstallState(raw: unknown): InstallState {
  if (!raw || typeof raw !== 'object') return EMPTY_INSTALL
  const r = raw as Record<string, unknown>
  return {
    visits: count(r.visits),
    lastVisit: time(r.lastVisit),
    dismissals: count(r.dismissals),
    dismissedAt: time(r.dismissedAt),
    installed: r.installed === true,
  }
}

export function registerVisit(s: InstallState, now: number): InstallState {
  const fresh = s.lastVisit === null || now - s.lastVisit >= VISIT_GAP_MS || now < s.lastVisit
  return { ...s, visits: fresh ? s.visits + 1 : s.visits, lastVisit: now }
}

export const dismissInstall = (s: InstallState, now: number): InstallState => ({ ...s, dismissals: s.dismissals + 1, dismissedAt: now })

export const markInstalled = (s: InstallState): InstallState => (s.installed ? s : { ...s, installed: true })

/*
 * Se invita solo si se puede instalar desde aquí, no está instalada, no se ha rechazado 3 veces,
 * han pasado 14 días desde el último rechazo y la app ya ha aportado algo: hay algún favorito
 * guardado o es al menos la 3ª visita.
 */
export function shouldOfferInstall(platform: InstallPlatform, s: InstallState, opts: { hasFavs: boolean; now: number }): boolean {
  if (platform === 'standalone' || platform === 'other') return false
  if (s.installed || s.dismissals >= MAX_DISMISSALS) return false
  if (s.dismissedAt !== null && opts.now - s.dismissedAt < INSTALL_COOLDOWN_MS) return false
  return opts.hasFavs || s.visits >= VISITS_FOR_OFFER
}
