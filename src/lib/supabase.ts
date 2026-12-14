import type { SupabaseClient } from '@supabase/supabase-js'

// Valores del proyecto de producción. La publishable key es pública por diseño (va en el
// bundle del navegador); la seguridad la ponen las políticas RLS de la tabla favorites.
// Las variables VITE_SUPABASE_* permiten apuntar a otro proyecto (o vaciarlas para desactivar cuentas).
const DEFAULT_URL = 'https://zfcjqvbdywkmqaamfieb.supabase.co'
const DEFAULT_KEY = 'sb_publishable_Xj9QdtzIpSCzVQDpLKKZbg_GZntCeTZ'

const url = (import.meta.env.VITE_SUPABASE_URL ?? DEFAULT_URL).trim()
const anonKey = (import.meta.env.VITE_SUPABASE_ANON_KEY ?? DEFAULT_KEY).trim()

// La librería va en un chunk aparte para no retrasar el primer pintado; null si no hay
// configuración, y entonces todo lo relacionado con cuentas se oculta.
export const supabase: Promise<SupabaseClient> | null =
  url && anonKey
    ? import('@supabase/supabase-js').then(({ createClient }) =>
        createClient(url, anonKey, {
          auth: { flowType: 'pkce', persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
        }),
      )
    : null
