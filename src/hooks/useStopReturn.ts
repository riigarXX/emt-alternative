import { useCallback, useLayoutEffect, useRef } from 'react'
import { buzz } from '../lib/format'
import type { Stop } from '../lib/types'

// Al abrir una pantalla desde una lista y volver, se recupera la posición y el foco.
// `openKey` identifica la pantalla abierta (undefined: se ve la lista).
export function useReturnFocus(openKey: string | undefined) {
  const returnTo = useRef<{ focusId: string; y: number } | null>(null)

  useLayoutEffect(() => {
    if (openKey) {
      window.scrollTo(0, 0)
      return
    }
    if (!returnTo.current) return
    const { focusId, y } = returnTo.current
    returnTo.current = null
    window.scrollTo(0, y)
    document.getElementById(focusId)?.focus({ preventScroll: true })
  }, [openKey])

  return useCallback((focusId: string) => {
    buzz()
    returnTo.current = { focusId, y: window.scrollY }
  }, [])
}

export function useStopReturn(open: Stop | undefined, onOpen: (s: Stop) => void) {
  const remember = useReturnFocus(open?.id)
  return (s: Stop) => {
    remember(`result-${s.id}`)
    onOpen(s)
  }
}
