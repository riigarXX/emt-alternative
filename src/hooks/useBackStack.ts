import { useEffect, useMemo, useRef, useState } from 'react'
import type { Layer } from '../lib/types'

// Pantallas superpuestas (tarjeta del mapa, parada, recorrido). Cada una es una entrada del
// historial y la pila vive en history.state, así que "atrás" las cierra en orden y los botones
// de cerrar pasan por el mismo camino sin dejar entradas fantasma.
export const readStack = (): Layer[] => (window.history.state as { stack?: Layer[] } | null)?.stack || []

export function useBackStack(onNavigate: (stack: Layer[]) => void) {
  const [stack, setStack] = useState(readStack)
  const leaving = useRef(false) // hay un history.go() en vuelo: evita retroceder dos veces
  const navigated = useRef(onNavigate)
  navigated.current = onNavigate

  useEffect(() => {
    window.history.scrollRestoration = 'manual'
    const onPop = () => {
      leaving.current = false
      const next = readStack()
      setStack(next)
      navigated.current(next)
    }
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])

  const actions = useMemo(() => {
    const write = (method: 'pushState' | 'replaceState', next: Layer[]) => {
      window.history[method]({ stack: next }, '')
      setStack(next)
    }
    const back = (n = 1) => {
      const steps = Math.min(n, readStack().length)
      if (!steps || leaving.current) return
      leaving.current = true
      window.history.go(-steps)
    }
    return {
      push: (layer: Layer) => { if (!leaving.current) write('pushState', [...readStack(), layer]) },
      replaceTop: (layer: Layer) => { if (!leaving.current) write('replaceState', [...readStack().slice(0, -1), layer]) },
      back: () => back(1),
      clear: () => back(Infinity),
    }
  }, [])

  return { stack, ...actions }
}
