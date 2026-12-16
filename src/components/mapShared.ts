// Piezas comunes de los mapas Leaflet (todos se cargan en diferido).
import L from 'leaflet'
import { bikeLevel } from '../lib/bicimad'
import type { BikeStation } from '../lib/types'

// Teselas estándar de OpenStreetMap (sin clave).
export const TILES = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png'
export const TILE_OPTIONS: L.TileLayerOptions = {
  maxZoom: 19,
  attribution:
    '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>',
}

// Leaflet mete el texto de tooltips e iconos como HTML: los nombres de la EMT se escapan.
export const escapeHtml = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] ?? c)

// Estética de cómic (rojo intenso, negro y blanco, contornos gruesos y formas angulosas), la misma del
// bus 3D. Polilíneas y círculos se pintan en SVG/canvas: sus colores no pueden venir del CSS.
export const MAP_RED = '#e5101b'
export const MAP_INK = '#0b0b0b'
const MAP_PASSED = '#3a3a3c'

// Recorrido: línea roja sobre otra negra más ancha (el contorno), con esquinas en inglete.
export const ROUTE_CASING: L.PolylineOptions = { color: MAP_INK, weight: 10, opacity: 1, interactive: false, lineCap: 'butt', lineJoin: 'miter' }
export const ROUTE_RED: L.PolylineOptions = { color: MAP_RED, weight: 6, opacity: 1, interactive: false, lineCap: 'butt', lineJoin: 'miter' }
// Recorrido completo bajo el tramo pendiente: gris oscuro a guiones (lo ya recorrido y lo que queda tras la parada).
export const ROUTE_DASHED: L.PolylineOptions = { color: MAP_PASSED, weight: 4, opacity: 0.85, dashArray: '8 7', interactive: false, lineCap: 'butt', lineJoin: 'miter' }

// Parada: blanca con borde negro grueso. Los círculos son baratos (Cercanas puede pintar 150 en canvas).
export const STOP_MARK: L.CircleMarkerOptions = { radius: 6, color: MAP_INK, weight: 3, fillColor: '#fff', fillOpacity: 1, interactive: false }
export const PASSED_MARK: L.CircleMarkerOptions = { ...STOP_MARK, radius: 5, color: MAP_PASSED, fillColor: '#a1a1a6' }
export const END_MARK: L.CircleMarkerOptions = { ...STOP_MARK, radius: 8, weight: 3.5, fillColor: MAP_RED }
// Tú: punto negro con aro blanco y halo rojo, distinto de cualquier parada.
export const ME_DOT: L.CircleMarkerOptions = { radius: 7, color: '#fff', weight: 3, fillColor: MAP_INK, fillOpacity: 1, interactive: false }
export const ME_HALO: L.CircleMarkerOptions = { radius: 12, color: MAP_RED, weight: 3, opacity: 1, fill: false, interactive: false }
export const ME_ACCURACY: L.CircleOptions = { weight: 1, color: MAP_RED, fillColor: MAP_RED, fillOpacity: 0.08, interactive: false }

// Marcas angulosas en HTML (pocas por mapa): estrella para favoritas, estallido para la parada destacada.
const mark = (shape: string, size: number) =>
  L.divIcon({ className: 'p5-mark', iconSize: [size, size], html: `<span class="${shape}"></span>` })
export const FAV_ICON = mark('p5-star', 26)
export const BURST_ICON = mark('p5-burst', 32)
export const BURST_BIG_ICON = mark('p5-burst', 42)
// desplazamiento de la etiqueta permanente sobre el estallido pequeño
export const BURST_LABEL_OFFSET: L.PointTuple = [0, -18]

// Estación de BiciMAD: cartela angulosa con el número de bicis, coloreada por disponibilidad (gris si
// está inactiva). Los iconos se reutilizan: solo hay unas pocas combinaciones de clase y número.
const bikeIcons = new Map<string, L.DivIcon>()
export function bikeIcon(s: Pick<BikeStation, 'bikes' | 'active'>, selected: boolean): L.DivIcon {
  const state = s.active ? `bike-${bikeLevel(s)}` : 'bike-off'
  const label = s.active ? String(Math.min(s.bikes, 99)) : '–'
  const key = `${state}|${label}|${selected ? 1 : 0}`
  let icon = bikeIcons.get(key)
  if (!icon) {
    const size = selected ? 40 : 30
    icon = L.divIcon({
      className: 'p5-mark bike-mark',
      iconSize: [size, size],
      html: `<span class="bike-pin ${state}${selected ? ' sel' : ''}">${label}</span>`,
    })
    bikeIcons.set(key, icon)
  }
  return icon
}
