import { useEffect, useState } from 'react'
import { getStops } from '../lib/api'
import { errorMessage } from '../lib/errors'
import type { Stop } from '../lib/types'

// `enabled` en false aplaza la descarga del listado hasta que haga falta.
export function useStops(enabled = true) {
  const [stops, setStops] = useState<Stop[] | null>(null)
  const [err, setErr] = useState('')
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    if (!enabled) return
    let alive = true
    setErr('')
    getStops().then((s) => alive && setStops(s)).catch((e: unknown) => alive && setErr(errorMessage(e)))
    return () => { alive = false }
  }, [attempt, enabled])

  return { stops, err, retry: () => setAttempt((a) => a + 1) }
}
