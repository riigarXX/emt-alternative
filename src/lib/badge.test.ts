import { describe, expect, it, vi } from 'vitest'
import { BADGE_MAX, badgeMinutes, badgeSupported, clearBadge, setBadge } from './badge'
import { NO_ETA } from './logic'

describe('badgeMinutes', () => {
  it('redondea los segundos hacia arriba a minutos', () => {
    expect(badgeMinutes(60)).toBe(1)
    expect(badgeMinutes(61)).toBe(2)
    expect(badgeMinutes(179)).toBe(3)
    expect(badgeMinutes(180)).toBe(3)
  })

  it('nunca baja de 1: el 0 borraría la insignia', () => {
    expect(badgeMinutes(0)).toBe(1)
    expect(badgeMinutes(20)).toBe(1)
    expect(badgeMinutes(-5)).toBe(1)
  })

  it('se queda en el tope de dos cifras', () => {
    expect(badgeMinutes(99 * 60)).toBe(99)
    expect(badgeMinutes(3 * 3600)).toBe(BADGE_MAX)
  })

  it('sin dato fiable no propone cambio', () => {
    expect(badgeMinutes(undefined)).toBeNull()
    expect(badgeMinutes(null)).toBeNull()
    expect(badgeMinutes(NaN)).toBeNull()
    expect(badgeMinutes(Infinity)).toBeNull()
    expect(badgeMinutes(NO_ETA)).toBeNull()
  })
})

describe('setBadge / clearBadge', () => {
  it('no hace nada sin soporte', () => {
    expect(badgeSupported({})).toBe(false)
    expect(badgeSupported(null)).toBe(false)
    expect(() => setBadge(3, {})).not.toThrow()
    expect(() => clearBadge({})).not.toThrow()
    expect(() => clearBadge(null)).not.toThrow()
  })

  it('llama a la API cuando existe', () => {
    const n = { setAppBadge: vi.fn(() => Promise.resolve()), clearAppBadge: vi.fn(() => Promise.resolve()) }
    expect(badgeSupported(n)).toBe(true)
    setBadge(4, n)
    clearBadge(n)
    expect(n.setAppBadge).toHaveBeenCalledWith(4)
    expect(n.clearAppBadge).toHaveBeenCalledOnce()
  })

  it('silencia rechazos y excepciones (iOS sin permiso de notificaciones)', async () => {
    const n = {
      setAppBadge: vi.fn(() => Promise.reject(new Error('NotAllowedError'))),
      clearAppBadge: vi.fn(() => { throw new Error('boom') }),
    }
    expect(() => setBadge(2, n)).not.toThrow()
    expect(() => clearBadge(n)).not.toThrow()
    await new Promise((r) => setTimeout(r, 0))
  })
})
