import { useCallback, useEffect, useRef, useState } from 'react'
import { DEFAULT_SETTINGS, applySettings, parseSettings, readCache, sameSettings, writeCache, type Settings } from '../lib/settings'
import { supabase } from '../lib/supabase'

// off: sin sesión (no hay menú); loading: leyendo la cuenta; saving: subiendo; saved: al día; error: no se pudo
export type SettingsStatus = 'off' | 'loading' | 'saving' | 'saved' | 'error'

export interface SettingsState {
  settings: Settings
  status: SettingsStatus
  update: (patch: Partial<Settings>) => void
}

const SAVE_DELAY_MS = 600
const TABLE = 'user_settings'

const defaults = (): Settings => ({ ...DEFAULT_SETTINGS })

/*
 * Ajustes ligados a la cuenta, con el mismo esquema que useFavoritesSync:
 * - Hasta que se sabe si hay sesión se usan los de la caché (los del último usuario con sesión), que
 *   el script de index.html ya aplicó antes de React; sin sesión, valores por defecto y caché borrada.
 * - Con sesión: se leen de la cuenta, salvo que haya cambios locales pendientes, que se suben antes.
 * - Cada cambio se aplica al momento y se sube con un upsert diferido. Si falla (sin red o con la
 *   tabla aún sin crear) se queda en local y se reintenta solo al volver la red o la app a primer plano.
 */
export function useSettings(uid: string | null, authLoading: boolean): SettingsState {
  const [settings, setSettings] = useState<Settings>(() => (supabase ? readCache()?.settings : null) ?? defaults())
  const [status, setStatus] = useState<SettingsStatus>('off')
  const settingsRef = useRef(settings)
  settingsRef.current = settings
  const uidRef = useRef(uid)
  uidRef.current = uid
  const queue = useRef<Promise<void>>(Promise.resolve())
  const timer = useRef<ReturnType<typeof setTimeout>>()
  const scheduleSave = useRef<(() => void) | null>(null)

  useEffect(() => {
    applySettings(settings)
  }, [settings])

  useEffect(() => {
    clearTimeout(timer.current)
    scheduleSave.current = null
    if (authLoading) return
    if (!uid || !supabase) {
      writeCache(null)
      setSettings((s) => (sameSettings(s, DEFAULT_SETTINGS) ? s : defaults()))
      setStatus('off')
      return
    }
    const client = supabase
    const current = () => uidRef.current === uid

    const cached = readCache()
    if (cached?.uid !== uid) {
      // la caché era de otra cuenta: no se mezclan sus ajustes con los de esta
      writeCache(null)
      setSettings((s) => (sameSettings(s, DEFAULT_SETTINGS) ? s : defaults()))
      settingsRef.current = defaults()
    }

    const upload = async () => {
      const sent = settingsRef.current
      const sb = await client
      const { error } = await sb.from(TABLE).upsert({ user_id: uid, settings: sent, updated_at: new Date().toISOString() })
      if (error) throw error
      if (!current()) return
      if (sameSettings(settingsRef.current, sent)) writeCache({ uid, settings: sent, dirty: false })
      else scheduleSave.current?.() // hubo cambios mientras subía
    }

    const pull = async () => {
      const sb = await client
      const { data, error } = await sb.from(TABLE).select('settings').eq('user_id', uid).maybeSingle()
      if (error) throw error
      if (!current()) return
      // si mientras tanto se cambió algo aquí, manda lo local
      const c = readCache()
      if (c?.uid === uid && c.dirty) return upload()
      const next = data ? parseSettings((data as { settings?: unknown }).settings) : settingsRef.current
      writeCache({ uid, settings: next, dirty: false })
      settingsRef.current = next
      setSettings((s) => (sameSettings(s, next) ? s : next))
    }

    // en fila, como los favoritos: nunca se cruzan una lectura y una escritura
    const run = (op: () => Promise<void>, busy: SettingsStatus) => {
      queue.current = queue.current
        .then(async () => {
          if (!current()) return
          setStatus(busy)
          await op()
          if (current()) setStatus('saved')
        })
        .catch(() => { if (current()) setStatus('error') })
    }
    const refresh = () => {
      clearTimeout(timer.current)
      const c = readCache()
      if (c?.uid === uid && c.dirty) run(upload, 'saving')
      else run(pull, 'loading')
    }
    scheduleSave.current = () => {
      clearTimeout(timer.current)
      setStatus('saving')
      timer.current = setTimeout(() => run(upload, 'saving'), SAVE_DELAY_MS)
    }

    refresh()

    const onVisibility = () => {
      if (document.visibilityState === 'visible') return refresh()
      const c = readCache()
      if (c?.uid === uid && c.dirty) {
        // al ir a segundo plano se sube ya lo pendiente: el móvil puede cerrar la app
        clearTimeout(timer.current)
        run(upload, 'saving')
      }
    }
    window.addEventListener('online', refresh)
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      clearTimeout(timer.current)
      scheduleSave.current = null
      window.removeEventListener('online', refresh)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [uid, authLoading])

  const update = useCallback((patch: Partial<Settings>) => {
    const next = parseSettings({ ...settingsRef.current, ...patch })
    if (sameSettings(next, settingsRef.current)) return
    settingsRef.current = next
    setSettings(next)
    const id = uidRef.current
    if (!id || !scheduleSave.current) return
    writeCache({ uid: id, settings: next, dirty: true })
    scheduleSave.current()
  }, [])

  return { settings, status, update }
}
