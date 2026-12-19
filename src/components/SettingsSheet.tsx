import { useEffect, type ReactNode } from 'react'
import type { SettingsStatus } from '../hooks/useSettings'
import { buzz } from '../lib/format'
import { BUS_STYLES, FAV_ORDERS, TEXT_SIZES, THEMES, type BusStyle, type FavOrder, type Settings, type TextSize, type Theme } from '../lib/settings'
import { Icon, I } from './Icon'

const FAV_ORDER_LABEL: Record<FavOrder, [string, string]> = {
  manual: ['En el orden en que las guardaste', 'Arriba se destacan las cercanas y las de esta franja horaria.'],
  distance: ['Por distancia', 'La más cercana primero. Usa tu ubicación.'],
  alpha: ['Alfabético', 'Por el nombre que ves en cada parada.'],
}
const TEXT_LABEL: Record<TextSize, string> = { 100: 'Normal', 115: 'Grande', 130: 'Muy grande', 150: 'Máximo' }
const THEME_LABEL: Record<Theme, [string, string]> = {
  tinta: ['Tinta', 'Fondo negro (el de siempre).'],
  papel: ['Papel', 'Fondo claro.'],
  contraste: ['Alto contraste', 'Negro puro y blanco, sin adornos.'],
}
const BUS_LABEL: Record<BusStyle, [string, string]> = {
  '3d': ['3D', 'El autobús en 3D sobre el mapa.'],
  flat: ['Plano', 'Un icono simple: más ligero y gasta menos batería.'],
}

function statusText(status: SettingsStatus) {
  if (status === 'loading') return 'Cargando tus ajustes…'
  if (status === 'saving') return 'Guardando…'
  if (status === 'saved') return 'Guardado en tu cuenta'
  if (status === 'error') return navigator.onLine ? 'No se pudo guardar en tu cuenta. Se aplica en este dispositivo.' : 'Sin conexión: se guardará en tu cuenta al volver.'
  return ''
}

interface GroupProps<T extends string | number> {
  name: string
  legend: string
  options: readonly T[]
  value: T
  label: (v: T) => [string, string?]
  onChange: (v: T) => void
  children?: ReactNode
}

function OptionGroup<T extends string | number>({ name, legend, options, value, label, onChange, children }: GroupProps<T>) {
  return (
    <fieldset className="settings-group">
      <legend>{legend}</legend>
      <div className="settings-options" role="radiogroup" aria-label={legend}>
        {options.map((o) => {
          const [text, hint] = label(o)
          const id = `set-${name}-${o}`
          return (
            <label key={o} className={`settings-option ${o === value ? 'on' : ''}`} htmlFor={id}>
              <input
                id={id}
                type="radio"
                name={name}
                value={String(o)}
                checked={o === value}
                aria-describedby={hint ? `${id}-hint` : undefined}
                onChange={() => { buzz(); onChange(o) }}
              />
              <span className="settings-option-text">{text}</span>
              {hint && <small id={`${id}-hint`} className="settings-option-hint">{hint}</small>}
            </label>
          )
        })}
      </div>
      {children}
    </fieldset>
  )
}

interface Props {
  settings: Settings
  status: SettingsStatus
  onChange: (patch: Partial<Settings>) => void
  onClose: () => void
}

export function SettingsSheet({ settings, status, onChange, onClose }: Props) {
  useEffect(() => {
    // se abre encima de la hoja de cuenta: al cerrarse, el fondo debe seguir bloqueado por ella
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { document.body.style.overflow = prev }
  }, [])

  const state = statusText(status)

  return (
    <div className="sheet-bg settings-bg" onClick={onClose}>
      <div className="sheet settings-sheet" role="dialog" aria-modal="true" aria-labelledby="settings-title" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-top">
          <div className="grab" />
          <div className="sheet-head">
            <div>
              <strong id="settings-title">Ajustes</strong>
              <small>Se guardan en tu cuenta</small>
            </div>
            <button className="icon-btn light" aria-label="Cerrar" onClick={onClose}><Icon d={I.close} size={20} /></button>
          </div>
        </div>

        <div className="sheet-body">
          <p className={`settings-status is-${status}`} aria-live="polite">{state}</p>

          <OptionGroup
            name="fav-order"
            legend="Orden de favoritos"
            options={FAV_ORDERS}
            value={settings.favOrder}
            label={(v) => FAV_ORDER_LABEL[v]}
            onChange={(favOrder) => onChange({ favOrder })}
          />

          <OptionGroup
            name="text-size"
            legend="Tamaño de letra"
            options={TEXT_SIZES}
            value={settings.textSize}
            label={(v) => [`${TEXT_LABEL[v]} (${v} %)`]}
            onChange={(textSize) => onChange({ textSize })}
          >
            {/* el tamaño se aplica a toda la app al elegirlo: la muestra enseña cómo quedan los tiempos */}
            <p className="settings-preview" aria-hidden="true">
              <span className="settings-preview-eta">3 min</span>
              <span className="settings-preview-text">Línea 27 a Plaza de Castilla</span>
            </p>
          </OptionGroup>

          <OptionGroup
            name="theme"
            legend="Tema"
            options={THEMES}
            value={settings.theme}
            label={(v) => THEME_LABEL[v]}
            onChange={(theme) => onChange({ theme })}
          />

          <OptionGroup
            name="bus"
            legend="Autobús en el mapa"
            options={BUS_STYLES}
            value={settings.bus}
            label={(v) => BUS_LABEL[v]}
            onChange={(bus) => onChange({ bus })}
          />
        </div>
      </div>
    </div>
  )
}
