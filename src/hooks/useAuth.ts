import type { Session, SupabaseClient, User } from '@supabase/supabase-js'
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
  /** La PWA instalada espera a que el login termine en el navegador externo. */
  pending: boolean
  signIn: () => Promise<void>
  cancelPending: () => void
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

/*
 * Relevo del login en la PWA instalada: Google se abre en un navegador externo con otro
 * almacenamiento, así que la vuelta no llega a la app. Se le pide a Google que vuelva a
 * /auth-relay.html?pair=…, que deja el code en Supabase (auth_relay_put) y la app lo recoge
 * (auth_relay_take) y lo canjea con el code_verifier que solo ella tiene.
 */
const RELAY_KEY = 'bus.authRelay'
const RELAY_TTL = 10 * 60 * 1000
const RELAY_POLL = 2000

interface Relay {
  pair: string
  at: number
}

const isStandalone = () =>
  window.matchMedia('(display-mode: standalone)').matches ||
  (navigator as Navigator & { standalone?: boolean }).standalone === true

function readRelay(): Relay | null {
  try {
    const r = JSON.parse(localStorage.getItem(RELAY_KEY) ?? 'null') as Partial<Relay> | null
    if (r && typeof r.pair === 'string' && typeof r.at === 'number' && Date.now() - r.at < RELAY_TTL) return { pair: r.pair, at: r.at }
  } catch {
    // valor corrupto: se descarta
  }
  localStorage.removeItem(RELAY_KEY)
  return null
}

function newPair() {
  const bytes = crypto.getRandomValues(new Uint8Array(32))
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
}

async function startRelay(sb: SupabaseClient): Promise<Relay> {
  const relay = { pair: newPair(), at: Date.now() }
  const { data, error } = await sb.auth.signInWithOAuth({
    provider: 'google',
    options: { redirectTo: `${window.location.origin}/auth-relay.html?pair=${relay.pair}`, skipBrowserRedirect: true },
  })
  if (error) throw error
  localStorage.setItem(RELAY_KEY, JSON.stringify(relay))
  // Si el navegador bloquea la ventana, se navega aquí mismo: la vuelta a /auth-relay.html
  // tendrá el mismo almacenamiento y seguirá por el flujo normal (/?code=).
  if (!window.open(data.url, '_blank')) window.location.assign(data.url)
  return relay
}

export function useAuth(): Auth {
  const [session, setSession] = useState<Session | null>(null)
  const [loading, setLoading] = useState(supabase !== null)
  const [relay, setRelay] = useState<Relay | null>(() => (supabase ? readRelay() : null))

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

  const cancelPending = useCallback(() => {
    localStorage.removeItem(RELAY_KEY)
    setRelay(null)
  }, [])

  // Con sesión ya no hay nada que esperar (p. ej. si el navegador externo comparte almacenamiento con la app)
  useEffect(() => {
    if (session && relay) cancelPending()
  }, [session, relay, cancelPending])

  useEffect(() => {
    if (!supabase || !relay) return
    const client = supabase
    let alive = true
    let busy = false

    const poll = async () => {
      if (!alive || busy || document.visibilityState !== 'visible') return
      busy = true
      try {
        const sb = await client
        const { data, error } = await sb.rpc('auth_relay_take', { p_pair: relay.pair })
        if (!alive || error || typeof data !== 'string' || !data) return
        alive = false
        cancelPending()
        // onAuthStateChange actualizará la sesión; si el canje falla se vuelve a ofrecer el botón
        await sb.auth.exchangeCodeForSession(data).catch(() => {})
      } catch {
        // sin red: se reintenta en el siguiente ciclo
      } finally {
        busy = false
      }
    }

    void poll()
    const timer = setInterval(() => void poll(), RELAY_POLL)
    const expire = setTimeout(cancelPending, Math.max(0, relay.at + RELAY_TTL - Date.now()))
    const onVisible = () => void poll()
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('focus', onVisible)
    return () => {
      alive = false
      clearInterval(timer)
      clearTimeout(expire)
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('focus', onVisible)
    }
  }, [relay, cancelPending])

  const signIn = useCallback(async () => {
    if (!supabase) return
    const sb = await supabase
    if (isStandalone()) {
      setRelay(await startRelay(sb))
      return
    }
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

  return { enabled: supabase !== null, loading, session, user, pending: relay !== null, signIn, cancelPending, signOut }
}
