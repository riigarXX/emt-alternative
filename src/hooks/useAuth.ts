import type { Session, User } from '@supabase/supabase-js'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { supabase } from '../lib/supabase'

export interface AuthUser {
  id: string
  name: string
  email: string
  avatar: string | null
}

export interface Auth {
  enabled: boolean
  loading: boolean
  session: Session | null
  user: AuthUser | null
  signIn: () => Promise<void>
  signOut: () => Promise<void>
}

const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : '')

const toUser = (u: User): AuthUser => {
  const m = u.user_metadata ?? {}
  const email = u.email ?? ''
  return {
    id: u.id,
    name: str(m.full_name) || str(m.name) || email.split('@')[0] || 'Tu cuenta',
    email,
    avatar: str(m.avatar_url) || str(m.picture) || null,
  }
}

// Si el login se cancela o falla, Supabase vuelve con ?error=…; se quita sin tocar history.state
// (ahí vive la pila de pantallas). El ?code= del flujo PKCE ya lo retira la propia librería.
const AUTH_PARAMS = ['code', 'error', 'error_code', 'error_description']
function cleanAuthParams() {
  const url = new URL(window.location.href)
  if (!AUTH_PARAMS.some((p) => url.searchParams.has(p))) return
  AUTH_PARAMS.forEach((p) => url.searchParams.delete(p))
  window.history.replaceState(window.history.state, '', url.toString())
}

export function useAuth(): Auth {
  const [session, setSession] = useState<Session | null>(null)
  const [loading, setLoading] = useState(supabase !== null)

  useEffect(() => {
    if (!supabase) return
    let alive = true
    let unsubscribe: (() => void) | undefined
    supabase
      .then(async (sb) => {
        if (!alive) return
        // el callback no debe llamar a la librería (bloquearía su cerrojo interno): solo guarda estado
        const { data } = sb.auth.onAuthStateChange((_event, s) => { if (alive) setSession(s) })
        unsubscribe = () => data.subscription.unsubscribe()
        // espera a que termine la inicialización (incluido el canje del ?code= al volver de Google)
        const { data: { session: s } } = await sb.auth.getSession()
        if (alive) setSession(s)
      })
      .catch(() => {}) // sin red o sin librería: la app sigue sin cuenta
      .finally(() => {
        cleanAuthParams()
        if (alive) setLoading(false)
      })
    return () => {
      alive = false
      unsubscribe?.()
    }
  }, [])

  const signIn = useCallback(async () => {
    if (!supabase) return
    const sb = await supabase
    const { error } = await sb.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: window.location.origin } })
    if (error) throw error
  }, [])

  // 'local' cierra la sesión en este dispositivo aunque no haya red (y revoca el token si la hay)
  const signOut = useCallback(async () => {
    if (!supabase) return
    const sb = await supabase
    await sb.auth.signOut({ scope: 'local' })
  }, [])

  const sessionUser = session?.user
  const user = useMemo(() => (sessionUser ? toUser(sessionUser) : null), [sessionUser])

  return { enabled: supabase !== null, loading, session, user, signIn, signOut }
}
