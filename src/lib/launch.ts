import { isStopId } from './alerts'
import type { Stop, Tab } from './types'

// Parámetros de arranque: accesos directos del manifest (?tab=) y enlaces compartidos (?stop=).
export interface Launch {
  tab?: Tab
  stop?: string
}

const TABS: readonly Tab[] = ['favs', 'search', 'map', 'go']
const PARAMS = ['tab', 'stop']

export function readLaunch(): Launch {
  const q = new URLSearchParams(window.location.search)
  const tab = q.get('tab')
  const stop = q.get('stop')
  return {
    tab: TABS.find((t) => t === tab),
    stop: isStopId(stop) ? stop : undefined,
  }
}

// Solo se quitan los parámetros propios: el ?code= del login lo retira useAuth/Supabase, y
// history.state (donde vive la pila de pantallas) se conserva tal cual.
export function cleanLaunchParams() {
  const url = new URL(window.location.href)
  if (!PARAMS.some((p) => url.searchParams.has(p))) return
  PARAMS.forEach((p) => url.searchParams.delete(p))
  window.history.replaceState(window.history.state, '', url.toString())
}

export const stopUrl = (id: string) => `${window.location.origin}/?stop=${encodeURIComponent(id)}`

export type ShareResult = 'shared' | 'copied' | 'cancelled' | 'failed'

export async function shareStop(stop: Stop, title = stop.name): Promise<ShareResult> {
  const url = stopUrl(stop.id)
  const name = title || `Parada ${stop.id}`
  if (navigator.share) {
    try {
      await navigator.share({ title: name, text: `Tiempos del bus en ${name} (parada ${stop.id})`, url })
      return 'shared'
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') return 'cancelled'
      // otros fallos (p. ej. sin permiso): se intenta copiar el enlace
    }
  }
  try {
    await navigator.clipboard.writeText(url)
    return 'copied'
  } catch {
    return 'failed'
  }
}
