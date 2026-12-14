import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react'
import { mergeFavs, parseFavs, toStored } from '../lib/favorites'
import { supabase } from '../lib/supabase'
import type { Stop } from '../lib/types'

export type SyncStatus = 'off' | 'syncing' | 'synced' | 'error'

export interface SyncState {
  status: SyncStatus
  lastSync: number | null
}

const UPLOAD_DELAY_MS = 800
const TABLE = 'favorites'

// Vínculo entre la caché local de favoritos y una cuenta. `dirty` marca cambios locales que
// aún no han llegado a la nube; se guarda en localStorage para sobrevivir a recargas sin red.
const META_KEY = 'bus.favs.sync'
interface Meta {
  uid: string
  dirty: boolean
}

const readMeta = (): Meta | null => {
  try {
    const m = JSON.parse(localStorage.getItem(META_KEY) ?? 'null') as Partial<Meta> | null
    return m && typeof m.uid === 'string' ? { uid: m.uid, dirty: Boolean(m.dirty) } : null
  } catch {
    return null
  }
}
const writeMeta = (m: Meta | null) => {
  try {
    if (m) localStorage.setItem(META_KEY, JSON.stringify(m))
    else localStorage.removeItem(META_KEY)
  } catch {
    // almacenamiento lleno o bloqueado: se sincroniza igual, solo se pierde el aviso de pendientes
  }
}

const key = (favs: Stop[]) => JSON.stringify(toStored(favs))

/*
 * localStorage sigue siendo la fuente de verdad local; la nube es una copia por usuario.
 * - Primer enlace de una cuenta en este dispositivo (login): remoto + locales que falten, y se sube.
 * - Arranques posteriores y vuelta a primer plano: si no hay cambios pendientes, manda la nube
 *   (así un borrado hecho en otro móvil no resucita); si los hay, se suben primero.
 * - Cada cambio local se sube con un upsert diferido; si falla, se reintenta al volver la red o
 *   al volver a primer plano.
 * `synced` guarda la última lista que coincide con la nube: lo que se aplica desde remoto o se
 * acaba de subir no cuenta como cambio local, y así descargar no provoca una nueva subida.
 */
export function useFavoritesSync(uid: string | null, favs: Stop[], setFavs: Dispatch<SetStateAction<Stop[]>>): SyncState {
  const [state, setState] = useState<SyncState>({ status: 'off', lastSync: null })
  const favsRef = useRef(favs)
  favsRef.current = favs
  const uidRef = useRef(uid)
  uidRef.current = uid
  const synced = useRef<string | null>(null) // null: aún no se sabe qué hay en la nube
  const queue = useRef<Promise<void>>(Promise.resolve())
  const timer = useRef<ReturnType<typeof setTimeout>>()
  const prevUid = useRef<string | null>(null)
  const scheduleUpload = useRef<(() => void) | null>(null)

  useEffect(() => {
    const was = prevUid.current
    prevUid.current = uid
    clearTimeout(timer.current)
    if (!uid || !supabase) {
      synced.current = null
      setState({ status: 'off', lastSync: null })
      // cerrar sesión deja los favoritos locales; el próximo login vuelve a fusionarlos
      if (was && !uid) writeMeta(null)
      return
    }
    const client = supabase
    const current = () => uidRef.current === uid

    const meta = readMeta()
    const linked = meta?.uid === uid
    // en un dispositivo ya enlazado la caché local refleja la nube salvo que haya pendientes
    synced.current = linked && !meta.dirty ? key(favsRef.current) : null

    const fail = () => { if (current()) setState((s) => ({ ...s, status: 'error' })) }
    const done = () => { if (current()) setState({ status: 'synced', lastSync: Date.now() }) }

    const upload = async () => {
      const stops = toStored(favsRef.current)
      const k = JSON.stringify(stops)
      const sb = await client
      const { error } = await sb.from(TABLE).upsert({ user_id: uid, stops, updated_at: new Date().toISOString() })
      if (error) throw error
      if (!current()) return
      synced.current = k
      if (key(favsRef.current) === k) writeMeta({ uid, dirty: false })
      else scheduleUpload.current?.() // hubo cambios mientras subía
    }

    const pull = async () => {
      const sb = await client
      const { data, error } = await sb.from(TABLE).select('stops').eq('user_id', uid).maybeSingle()
      if (error) throw error
      if (!current()) return
      const m = readMeta()
      // si mientras tanto hubo cambios locales, se suben en vez de pisarlos con lo descargado
      if (m?.uid === uid && m.dirty) return upload()
      const local = favsRef.current
      const remote = data ? parseFavs((data as { stops?: unknown }).stops) : null
      const firstLink = m?.uid !== uid
      const next = remote === null ? local : firstLink ? mergeFavs(remote, local) : remote
      const k = key(next)
      synced.current = k
      writeMeta({ uid, dirty: false })
      if (k !== key(local)) setFavs(next)
      if (remote === null || k !== JSON.stringify(toStored(remote))) await upload()
    }

    // las operaciones van en fila: nunca hay una subida y una descarga cruzándose
    const run = (op: () => Promise<void>) => {
      queue.current = queue.current
        .then(async () => {
          if (!current()) return
          setState((s) => ({ ...s, status: 'syncing' }))
          await op()
          done()
        })
        .catch(fail)
    }
    const refresh = () => {
      clearTimeout(timer.current)
      const m = readMeta()
      run(m?.uid === uid && m.dirty ? upload : pull)
    }
    scheduleUpload.current = () => {
      clearTimeout(timer.current)
      timer.current = setTimeout(() => run(upload), UPLOAD_DELAY_MS)
    }

    refresh()

    const onVisibility = () => {
      if (document.visibilityState === 'visible') return refresh()
      const m = readMeta()
      if (m?.uid === uid && m.dirty) {
        // al ir a segundo plano se sube ya lo pendiente: el móvil puede cerrar la app
        clearTimeout(timer.current)
        run(upload)
      }
    }
    window.addEventListener('online', refresh)
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      clearTimeout(timer.current)
      scheduleUpload.current = null
      window.removeEventListener('online', refresh)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [uid, setFavs])

  // cambio local de favoritos (añadir, borrar, deshacer, reordenar…) con la sesión enlazada
  useEffect(() => {
    if (!uid || synced.current === null || key(favs) === synced.current) return
    writeMeta({ uid, dirty: true })
    scheduleUpload.current?.()
  }, [uid, favs])

  return state
}
