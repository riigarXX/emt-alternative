import { useLayoutEffect, useRef } from 'react'
import { buzz } from '../lib/format'
import type { Stop } from '../lib/types'

// Al abrir una parada desde una lista y volver, se recupera la posición y el foco.
export function useStopReturn(open: Stop | undefined, onOpen: (s: Stop) => void) {
  const returnTo = useRef<{ id: string; y: number } | null>(null)
  const openId = open?.id

  useLayoutEffect(() => {
    if (openId) {
      window.scrollTo(0, 0)
      return
    }
    if (!returnTo.current) return
    const { id, y } = returnTo.current
    returnTo.current = null
    window.scrollTo(0, y)
    document.getElementById(`result-${id}`)?.focus({ preventScroll: true })
  }, [openId])

  return (s: Stop) => {
    buzz()
    returnTo.current = { id: s.id, y: window.scrollY }
    onOpen(s)
  }
}
