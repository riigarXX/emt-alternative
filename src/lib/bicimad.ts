// Estaciones de BiciMAD: validación de lo que llega del proxy y nivel de disponibilidad. Lógica pura.
import { validPoint } from './geo'
import type { BikeLevel, BikeStation, EmtBikeStation } from './types'

// Con menos bicis que esto, la estación se marca como "pocas".
export const LOW_BIKES = 3

const count = (v: unknown): number => {
  const n = typeof v === 'number' || typeof v === 'string' ? Number(v) : NaN
  return Number.isFinite(n) && n >= 0 ? Math.round(n) : 0
}

const text = (v: unknown): string => (typeof v === 'string' || typeof v === 'number' ? String(v).trim() : '')

export function parseBikeStation(raw: EmtBikeStation | null | undefined): BikeStation | null {
  if (!raw || typeof raw !== 'object') return null
  const id = text(raw.id)
  const p = validPoint([raw.lon, raw.lat])
  if (!id || !p) return null
  const bikes = count(raw.bikes)
  const docks = count(raw.docks)
  return {
    id,
    name: text(raw.name) || `Estación ${id}`,
    address: text(raw.address),
    lat: p.lat,
    lon: p.lon,
    bikes,
    docks,
    total: Math.max(count(raw.total), bikes + docks),
    active: raw.active !== false,
  }
}

export function parseBikeStations(data: unknown): BikeStation[] {
  if (!Array.isArray(data)) return []
  return data.map((r) => parseBikeStation(r as EmtBikeStation)).filter((s): s is BikeStation => s !== null)
}

export const bikeLevel = (s: Pick<BikeStation, 'bikes'>): BikeLevel => (s.bikes <= 0 ? 'empty' : s.bikes < LOW_BIKES ? 'low' : 'ok')
