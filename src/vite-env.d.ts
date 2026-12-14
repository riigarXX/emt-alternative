/// <reference types="vite/client" />

interface ImportMetaEnv {
  // Cuentas opcionales (Supabase). Si falta alguna, la app funciona sin login.
  readonly VITE_SUPABASE_URL?: string
  readonly VITE_SUPABASE_ANON_KEY?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
