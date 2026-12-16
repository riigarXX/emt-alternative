import { useEffect } from 'react'
import { useInstallPrompt } from '../hooks/useInstallPrompt'
import { buzz } from '../lib/format'
import type { InstallPlatform } from '../lib/install'
import { Icon, I } from './Icon'

/* ---------- Instrucciones para añadir la app a la pantalla de inicio en iPhone/iPad ---------- */
export function InstallHelp({ platform }: { platform: InstallPlatform }) {
  const safari = platform !== 'ios-other'
  return (
    <div className="install-help">
      <ol className="install-steps" role="list">
        <li>
          <Icon d={I.iosShare} size={20} />
          <span>
            {safari ? (
              <>Toca el botón <b>Compartir</b> en la barra de Safari.</>
            ) : (
              <>Toca el botón <b>Compartir</b> de tu navegador (en Chrome, junto a la barra de direcciones).</>
            )}
          </span>
        </li>
        <li>
          <Icon d={I.plusSquare} size={20} />
          <span>Elige <b>Añadir a pantalla de inicio</b> y ábrela desde el icono.</span>
        </li>
      </ol>
      <p className="install-help-note">
        En iPhone hace falta para recibir avisos con la app cerrada.
        {!safari && ' Si tu navegador no ofrece la opción, abre esta página en Safari.'}
      </p>
    </div>
  )
}

/* ---------- Invitación a instalar, encima de la lista de favoritos ---------- */
export function InstallCard() {
  const install = useInstallPrompt()
  const { markSeen } = install
  useEffect(() => { markSeen() }, [markSeen])

  if (install.canPrompt) {
    return (
      <section className="install-card" role="region" aria-label="Instalar la app">
        <div className="install-card-head">
          <Icon d={I.install} size={20} />
          <div className="install-card-text">
            <strong>Instala Bus Madrid</strong>
            <span>Ábrela desde tu pantalla de inicio, a pantalla completa, y recibe los avisos con ella cerrada.</span>
          </div>
          <button className="install-card-close" aria-label="Descartar invitación a instalar" onClick={() => { buzz(); install.dismiss() }}>
            <Icon d={I.close} size={16} />
          </button>
        </div>
        <div className="install-card-actions">
          <button className="primary install-card-cta" onClick={() => { buzz(); void install.promptInstall() }}>
            Instalar
          </button>
        </div>
      </section>
    )
  }
  if (!install.isIOS) return null

  return (
    <section className="install-card" role="region" aria-label="Añadir la app a la pantalla de inicio">
      <div className="install-card-head">
        <Icon d={I.plusSquare} size={20} />
        <div className="install-card-text">
          <strong>Añádela a tu pantalla de inicio</strong>
        </div>
      </div>
      <InstallHelp platform={install.platform} />
      <div className="install-card-actions">
        <button className="primary install-card-cta" onClick={() => { buzz(); install.dismiss() }}>
          Entendido
        </button>
      </div>
    </section>
  )
}
