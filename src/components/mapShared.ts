// Piezas comunes de los mapas Leaflet (todos se cargan en diferido).
import type L from 'leaflet'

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
