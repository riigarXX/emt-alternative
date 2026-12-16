import { useCallback, useSyncExternalStore } from 'react'
import {
  detectPlatform,
  dismissInstall,
  EMPTY_INSTALL,
  isIosPlatform,
  markInstalled,
  parseInstallState,
  registerVisit,
  shouldOfferInstall,
  type InstallPlatform,
  type InstallState,
} from '../lib/install'

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>
}

export type InstallOutcome = 'accepted' | 'dismissed' | 'unavailable'

const KEY = 'bus.install'

/*
 * Estado compartido fuera de React: `beforeinstallprompt` puede llegar antes de montar ningún
 * componente (incluso antes de pintar la app), así que se escucha desde main.tsx con initInstall().
 */
interface Snapshot {
  platform: InstallPlatform
  state: InstallState
  // la invitación ya se ha enseñado en esta visita: el aviso de la nube espera a otra
  seen: boolean
}

let deferred: BeforeInstallPromptEvent | null = null
let state: InstallState = EMPTY_INSTALL
let seen = false
let started = false
let snapshot: Snapshot = { platform: 'other', state, seen }
const listeners = new Set<() => void>()

const isStandalone = () =>
  window.matchMedia?.('(display-mode: standalone)').matches === true ||
  (navigator as Navigator & { standalone?: boolean }).standalone === true

function emit() {
  snapshot = {
    platform: detectPlatform({
      ua: navigator.userAgent,
      maxTouchPoints: navigator.maxTouchPoints || 0,
      standalone: isStandalone(),
      hasPrompt: deferred !== null,
    }),
    state,
    seen,
  }
  listeners.forEach((l) => l())
}

function save(next: InstallState) {
  state = next
  try {
    localStorage.setItem(KEY, JSON.stringify(next))
  } catch {
    // sin almacenamiento (modo privado lleno…) solo se pierde el recuento
  }
  emit()
}

export function initInstall() {
  if (started || typeof window === 'undefined') return
  started = true
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault() // sin esto Chrome muestra su propia barra cuando quiere
    deferred = e as BeforeInstallPromptEvent
    emit()
  })
  window.addEventListener('appinstalled', () => {
    deferred = null
    save(markInstalled(state))
  })
  let stored: unknown = null
  try {
    stored = JSON.parse(localStorage.getItem(KEY) ?? 'null')
  } catch {
    stored = null
  }
  const visited = registerVisit(parseInstallState(stored), Date.now())
  // abierta como app: ya está instalada (Android comparte almacenamiento con el navegador)
  save(isStandalone() ? markInstalled(visited) : visited)
}

const subscribe = (l: () => void) => {
  listeners.add(l)
  return () => { listeners.delete(l) }
}
const getSnapshot = () => snapshot

export function dismissInstallOffer() {
  save(dismissInstall(state, Date.now()))
}

export function markInstallSeen() {
  if (seen) return
  seen = true
  emit()
}

// Debe llamarse dentro del toque del usuario: fuera de un gesto el navegador rechaza el diálogo.
export async function promptInstall(): Promise<InstallOutcome> {
  const ev = deferred
  if (!ev) return 'unavailable'
  // el evento solo sirve para un diálogo; si Chrome lo vuelve a ofrecer, llegará otro
  deferred = null
  try {
    await ev.prompt()
    const { outcome } = await ev.userChoice
    if (outcome === 'accepted') save(markInstalled(state))
    else save(dismissInstall(state, Date.now()))
    return outcome
  } catch {
    emit()
    return 'unavailable'
  }
}

export interface InstallPrompt {
  platform: InstallPlatform
  canPrompt: boolean
  isIOS: boolean
  installed: boolean
  seen: boolean
  shouldOffer: (hasFavs: boolean) => boolean
  promptInstall: () => Promise<InstallOutcome>
  dismiss: () => void
  markSeen: () => void
}

export function useInstallPrompt(): InstallPrompt {
  const snap = useSyncExternalStore(subscribe, getSnapshot)
  const shouldOffer = useCallback(
    (hasFavs: boolean) => shouldOfferInstall(snap.platform, snap.state, { hasFavs, now: Date.now() }),
    [snap]
  )
  return {
    platform: snap.platform,
    canPrompt: snap.platform === 'prompt',
    isIOS: isIosPlatform(snap.platform),
    installed: snap.platform === 'standalone' || snap.state.installed,
    seen: snap.seen,
    shouldOffer,
    promptInstall,
    dismiss: dismissInstallOffer,
    markSeen: markInstallSeen,
  }
}
