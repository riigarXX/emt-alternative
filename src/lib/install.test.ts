import { describe, expect, it } from 'vitest'
import {
  EMPTY_INSTALL,
  INSTALL_COOLDOWN_MS,
  VISIT_GAP_MS,
  detectPlatform,
  dismissInstall,
  isIosDevice,
  markInstalled,
  parseInstallState,
  registerVisit,
  shouldOfferInstall,
  type InstallEnv,
  type InstallState,
} from './install'

const UA = {
  iphoneSafari: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1',
  iphoneChrome: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/126.0.6478.54 Mobile/15E148 Safari/604.1',
  iphoneInstagram: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 335.0.0.20.95',
  iphoneWebView: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148',
  ipadOS: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15',
  android: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36',
  desktopFirefox: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:127.0) Gecko/20100101 Firefox/127.0',
}

const env = (ua: string, patch: Partial<InstallEnv> = {}): InstallEnv => ({ ua, maxTouchPoints: 5, standalone: false, hasPrompt: false, ...patch })

describe('isIosDevice', () => {
  it('reconoce iPhone y el iPad que se presenta como Mac táctil', () => {
    expect(isIosDevice(UA.iphoneSafari, 5)).toBe(true)
    expect(isIosDevice(UA.ipadOS, 5)).toBe(true)
  })
  it('un Mac de verdad no tiene pantalla táctil', () => {
    expect(isIosDevice(UA.ipadOS, 0)).toBe(false)
    expect(isIosDevice(UA.android, 5)).toBe(false)
  })
})

describe('detectPlatform', () => {
  it('instalada manda sobre todo lo demás', () => {
    expect(detectPlatform(env(UA.iphoneSafari, { standalone: true }))).toBe('standalone')
    expect(detectPlatform(env(UA.android, { standalone: true, hasPrompt: true }))).toBe('standalone')
  })
  it('Chromium con beforeinstallprompt tiene diálogo nativo', () => {
    expect(detectPlatform(env(UA.android, { hasPrompt: true }))).toBe('prompt')
  })
  it('Chromium sin el evento no puede ofrecerla', () => {
    expect(detectPlatform(env(UA.android))).toBe('other')
    expect(detectPlatform(env(UA.desktopFirefox, { maxTouchPoints: 0 }))).toBe('other')
  })
  it('Safari en iPhone y en iPad', () => {
    expect(detectPlatform(env(UA.iphoneSafari))).toBe('ios-safari')
    expect(detectPlatform(env(UA.ipadOS))).toBe('ios-safari')
  })
  it('otros navegadores de iOS', () => {
    expect(detectPlatform(env(UA.iphoneChrome))).toBe('ios-other')
  })
  it('navegadores integrados en otras apps no pueden instalar', () => {
    expect(detectPlatform(env(UA.iphoneInstagram))).toBe('other')
    expect(detectPlatform(env(UA.iphoneWebView))).toBe('other')
  })
})

describe('parseInstallState', () => {
  it('lo que no es un objeto da el estado vacío', () => {
    for (const raw of [null, undefined, 'x', 3]) expect(parseInstallState(raw)).toEqual(EMPTY_INSTALL)
  })
  it('sanea campos mal formados', () => {
    expect(parseInstallState({ visits: -2, lastVisit: 'ayer', dismissals: 2.7, dismissedAt: NaN, installed: 'sí' })).toEqual({
      visits: 0,
      lastVisit: null,
      dismissals: 2,
      dismissedAt: null,
      installed: false,
    })
  })
  it('conserva un estado válido', () => {
    const s: InstallState = { visits: 4, lastVisit: 1000, dismissals: 1, dismissedAt: 900, installed: true }
    expect(parseInstallState(s)).toEqual(s)
  })
})

describe('registerVisit', () => {
  const t0 = 1_700_000_000_000
  it('la primera cuenta', () => {
    expect(registerVisit(EMPTY_INSTALL, t0)).toMatchObject({ visits: 1, lastVisit: t0 })
  })
  it('una recarga al rato no es otra visita, pero alarga la sesión', () => {
    const s = registerVisit(registerVisit(EMPTY_INSTALL, t0), t0 + VISIT_GAP_MS - 1)
    expect(s).toMatchObject({ visits: 1, lastVisit: t0 + VISIT_GAP_MS - 1 })
  })
  it('pasado el margen sí cuenta', () => {
    expect(registerVisit(registerVisit(EMPTY_INSTALL, t0), t0 + VISIT_GAP_MS).visits).toBe(2)
  })
  it('un reloj que retrocede cuenta como visita nueva', () => {
    expect(registerVisit({ ...EMPTY_INSTALL, visits: 1, lastVisit: t0 }, t0 - 1).visits).toBe(2)
  })
})

describe('shouldOfferInstall', () => {
  const now = 1_700_000_000_000
  const visited = (visits: number): InstallState => ({ ...EMPTY_INSTALL, visits, lastVisit: now })

  it('necesita un momento de valor: algún favorito o la 3ª visita', () => {
    expect(shouldOfferInstall('prompt', visited(1), { hasFavs: false, now })).toBe(false)
    expect(shouldOfferInstall('prompt', visited(2), { hasFavs: false, now })).toBe(false)
    expect(shouldOfferInstall('prompt', visited(3), { hasFavs: false, now })).toBe(true)
    expect(shouldOfferInstall('ios-safari', visited(1), { hasFavs: true, now })).toBe(true)
  })
  it('nunca si ya está instalada o no se puede instalar desde aquí', () => {
    expect(shouldOfferInstall('standalone', visited(5), { hasFavs: true, now })).toBe(false)
    expect(shouldOfferInstall('other', visited(5), { hasFavs: true, now })).toBe(false)
    expect(shouldOfferInstall('prompt', markInstalled(visited(5)), { hasFavs: true, now })).toBe(false)
  })
  it('tras descartarla espera 14 días', () => {
    const s = dismissInstall(visited(5), now)
    expect(shouldOfferInstall('prompt', s, { hasFavs: true, now: now + INSTALL_COOLDOWN_MS - 1 })).toBe(false)
    expect(shouldOfferInstall('prompt', s, { hasFavs: true, now: now + INSTALL_COOLDOWN_MS })).toBe(true)
  })
  it('tras 3 descartes no vuelve a ofrecerse', () => {
    let s = visited(5)
    for (let i = 0; i < 3; i++) s = dismissInstall(s, now + i * INSTALL_COOLDOWN_MS)
    expect(s.dismissals).toBe(3)
    expect(shouldOfferInstall('prompt', s, { hasFavs: true, now: now + 100 * INSTALL_COOLDOWN_MS })).toBe(false)
  })
})

describe('markInstalled', () => {
  it('devuelve el mismo estado si ya lo estaba', () => {
    const s = markInstalled(EMPTY_INSTALL)
    expect(s.installed).toBe(true)
    expect(markInstalled(s)).toBe(s)
  })
})
