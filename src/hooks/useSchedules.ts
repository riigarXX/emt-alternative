import { useCallback, useEffect, useRef, useState } from 'react'
import { deleteSchedule, listSchedules, saveSchedule, type ScheduleInput } from '../lib/push'
import type { Schedule } from '../lib/types'

// Al volver a la app se recargan (para ver si ya avisaron hoy), como mucho una vez por minuto.
const RELOAD_MS = 60 * 1000

export interface Schedules {
  items: Schedule[]
  // rechaza con ScheduleError (mensaje para el usuario); llamar dentro del toque (pide permiso)
  save: (input: ScheduleInput) => Promise<void>
  remove: (id: string) => Promise<void>
}

/* Avisos programados de este dispositivo, guardados en el servidor de avisos (lib/push.ts). */
export function useSchedules(): Schedules {
  const [items, setItems] = useState<Schedule[]>([])
  const lastLoad = useRef(0)

  const reload = useCallback(async () => {
    lastLoad.current = Date.now()
    try {
      setItems(await listSchedules())
    } catch {
      // sin conexión o servidor caído: se conserva la última lista
    }
  }, [])

  useEffect(() => {
    void reload()
    const onVisible = () => {
      if (document.visibilityState === 'visible' && Date.now() - lastLoad.current > RELOAD_MS) void reload()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [reload])

  // saveSchedule se llama sin esperas previas: el permiso de notificaciones debe pedirse en el toque
  const save = (input: ScheduleInput) => saveSchedule(input).then(reload)
  const remove = (id: string) => deleteSchedule(id).then(() => setItems((xs) => xs.filter((s) => s.id !== id)))

  return { items, save, remove }
}
