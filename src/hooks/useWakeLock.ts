import { useEffect } from 'react'
import { useVisible } from './useVisible'

// Mantiene la pantalla encendida mientras `active`. El navegador suelta el bloqueo al pasar a segundo
// plano, así que se vuelve a pedir al volver. Sin soporte (o si lo deniega) no pasa nada.
export function useWakeLock(active: boolean) {
  const visible = useVisible()

  useEffect(() => {
    if (!active || !visible || !('wakeLock' in navigator)) return
    let alive = true
    let lock: WakeLockSentinel | null = null
    navigator.wakeLock
      .request('screen')
      .then((l) => {
        if (alive) lock = l
        else void l.release().catch(() => {})
      })
      .catch(() => {})
    return () => {
      alive = false
      void lock?.release().catch(() => {})
    }
  }, [active, visible])
}
