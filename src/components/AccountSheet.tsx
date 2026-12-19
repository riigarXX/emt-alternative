import { useEffect, useState } from 'react'
import type { Auth, AuthUser } from '../hooks/useAuth'
import type { SyncState } from '../hooks/useFavoritesSync'
import { ago, buzz } from '../lib/format'
import { Icon, I } from './Icon'

export function Avatar({ user, size }: { user: AuthUser | null; size: number }) {
  const [broken, setBroken] = useState(false)
  if (!user?.avatar || broken) {
    return (
      <span className="avatar avatar-empty" style={{ width: size, height: size }}>
        <Icon d={I.user} size={Math.round(size * 0.55)} />
      </span>
    )
  }
  // Google sirve las fotos de perfil sin cabecera Referer
  return <img className="avatar" src={user.avatar} alt="" width={size} height={size} referrerPolicy="no-referrer" onError={() => setBroken(true)} />
}

const GoogleLogo = () => (
  <svg className="google-logo" width="20" height="20" viewBox="0 0 48 48" aria-hidden="true">
    <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
    <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
    <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
    <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
  </svg>
)

function syncText({ status, lastSync }: SyncState, now: number) {
  if (status === 'syncing') return 'Sincronizando…'
  if (status === 'error') return navigator.onLine ? 'No se pudo sincronizar, se reintentará' : 'Sin conexión, se guardará luego'
  if (status === 'synced' && lastSync) return `Sincronizado ${ago(lastSync, now)}`
  return ''
}

interface Props {
  auth: Auth
  sync: SyncState
  onClose: () => void
  onSettings: () => void
}

export function AccountSheet({ auth, sync, onClose, onSettings }: Props) {
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [now, setNow] = useState(Date.now)
  const { user } = auth

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 15000)
    return () => clearInterval(id)
  }, [])

  useEffect(() => {
    document.body.style.overflow = 'hidden'
    return () => { document.body.style.overflow = '' }
  }, [])

  const signIn = async () => {
    buzz()
    setErr('')
    setBusy(true)
    try {
      await auth.signIn() // si va bien, el navegador sale hacia Google (en la app instalada queda pendiente)
    } catch {
      setErr('No se pudo iniciar sesión. Inténtalo de nuevo.')
      setBusy(false)
    }
  }
  const cancelPending = () => {
    buzz()
    auth.cancelPending()
  }

  // En la app instalada el login sigue en otro navegador: la hoja no se queda bloqueada esperando
  useEffect(() => {
    if (auth.pending) setBusy(false)
  }, [auth.pending])
  const signOut = async () => {
    buzz()
    setBusy(true)
    try {
      await auth.signOut()
      onClose()
    } catch {
      setErr('No se pudo cerrar la sesión.')
    } finally {
      setBusy(false)
    }
  }

  const status = syncText(sync, now)

  return (
    <div className="sheet-bg" onClick={onClose}>
      <div className="sheet account-sheet" role="dialog" aria-modal="true" aria-labelledby="account-title" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-top">
          <div className="grab" />
          <div className="sheet-head">
            <div>
              <strong id="account-title">Tu cuenta</strong>
            </div>
            <button className="icon-btn light" aria-label="Cerrar" onClick={onClose}><Icon d={I.close} size={20} /></button>
          </div>
        </div>

        <div className="sheet-body">
          {auth.loading ? (
            <div className="skeleton" />
          ) : user ? (
            <>
              <div className="account-user">
                <Avatar user={user} size={56} />
                <div>
                  <strong>{user.name}</strong>
                  {user.email && <small>{user.email}</small>}
                </div>
              </div>
              {status && (
                <p className={`account-sync is-${sync.status}`} role="status">
                  <Icon d={I.cloud} size={16} /> {status}
                </p>
              )}
              <button className="account-settings" onClick={() => { buzz(); onSettings() }}>
                <span>Ajustes</span>
                <small>Orden de favoritos, letra, tema y mapa</small>
                <Icon d={I.chevron} size={16} />
              </button>
              {err && <p className="err">{err}</p>}
              <button className="account-signout" disabled={busy} onClick={signOut}>Cerrar sesión</button>
              <p className="hint-c dark">Al cerrar sesión tus paradas se quedan también en este dispositivo.</p>
            </>
          ) : auth.pending ? (
            <div className="account-pending" role="status">
              <span className="account-spinner" aria-hidden="true" />
              <p className="account-pending-text">Completa el inicio de sesión en el navegador y vuelve aquí…</p>
              <button className="account-cancel" onClick={cancelPending}>Cancelar</button>
            </div>
          ) : (
            <>
              <p className="account-intro">Guarda tus paradas en tu cuenta para no perderlas si borras los datos del navegador o cambias de móvil.</p>
              {err && <p className="err">{err}</p>}
              <button className="primary account-google" disabled={busy} onClick={signIn}>
                <GoogleLogo />
                Continuar con Google
              </button>
            </>
          )}
          <a className="account-privacy" href="/privacidad.html" target="_blank" rel="noopener">Política de privacidad</a>
        </div>
      </div>
    </div>
  )
}
