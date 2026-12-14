import type { SupabaseClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL?.trim()
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY?.trim()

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
