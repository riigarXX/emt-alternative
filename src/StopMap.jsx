// Mapa de paradas (Leaflet). Se carga en diferido: solo al entrar en la pestaña Mapa.
import { useEffect, useRef, useState } from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { SOL, stopsInBounds } from './logic.js'

const MIN_ZOOM = 15 // más lejos habría cientos de paradas amontonadas
const MAX_MARKERS = 150
const DEFAULT_ZOOM = 16
const USER_ZOOM = 17
const TAP_RADIUS_PX = 26

// Los marcadores se pintan en canvas, así que sus colores no pueden venir del CSS.
const STOP = { radius: 8, color: '#fff', weight: 2.5, fillColor: '#3a2fff', fillOpacity: 1 }
const FAV = { ...STOP, radius: 9, fillColor: '#ffb400' }
const SELECTED = { ...STOP, radius: 12, weight: 4, fillColor: '#f06a12' }
const ME = { radius: 8, color: '#fff', weight: 3, fillColor: '#16a765', fillOpacity: 1 }

// `memory` es un objeto mutable del padre que conserva la vista al desmontar el mapa.
export default function StopMap({ stops, userPos, autoCenter, centerOn, onCentered, selected, isFav, onSelect, memory }) {
  const el = useRef(null)
  const map = useRef(null)
  const stopLayer = useRef(null)
  const meLayer = useRef(null)
  const shown = useRef([])
  const select = useRef(onSelect)
  select.current = onSelect
  const [moves, setMoves] = useState(0)
  const [hint, setHint] = useState('')

  useEffect(() => {
    const start = memory.view || { center: [SOL.lat, SOL.lon], zoom: DEFAULT_ZOOM }
    const m = L.map(el.current, { preferCanvas: true, zoomControl: false, attributionControl: false }).setView(start.center, start.zoom)
    // arriba para que no la tapen la tarjeta de parada ni la barra de pestañas
    L.control.attribution({ position: 'topright' }).addTo(m)
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>',
    }).addTo(m)
    stopLayer.current = L.layerGroup().addTo(m)
    meLayer.current = L.layerGroup().addTo(m)

    m.on('moveend', () => {
      const c = m.getCenter()
      memory.view = { center: [c.lat, c.lng], zoom: m.getZoom() }
      setMoves((n) => n + 1)
    })
    // si el usuario ya está explorando, no le movemos el mapa cuando llegue el GPS
    m.on('dragstart', () => { memory.autoCentered = true })
    // En vez de depender de acertar en el círculo, se elige la parada más próxima al dedo.
    m.on('click', (e) => {
      let best = null
      let bestPx = TAP_RADIUS_PX
      for (const s of shown.current) {
        const px = m.latLngToContainerPoint([s.lat, s.lon]).distanceTo(e.containerPoint)
        if (px <= bestPx) {
          best = s
          bestPx = px
        }
      }
      if (best) memory.autoCentered = true
      select.current(best)
    })

    const resize = window.ResizeObserver && new ResizeObserver(() => m.invalidateSize())
    resize?.observe(el.current)
    map.current = m
    setMoves((n) => n + 1)
    return () => {
      resize?.disconnect()
      m.remove()
      map.current = null
    }
  }, [memory])

  useEffect(() => {
    const m = map.current
    stopLayer.current.clearLayers()
    shown.current = []
    if (m.getZoom() < MIN_ZOOM) {
      setHint('Acerca el mapa para ver las paradas')
      return
    }
    const b = m.getBounds().pad(0.05)
    const c = m.getCenter()
    const found = stopsInBounds(
      stops || [],
      { south: b.getSouth(), west: b.getWest(), north: b.getNorth(), east: b.getEast() },
      { lat: c.lat, lon: c.lng },
      MAX_MARKERS
    )
    setHint(found.total > found.stops.length ? 'Acerca el mapa para ver todas las paradas' : '')
    // la seleccionada va la última para quedar por encima
    const list = found.stops.filter((s) => s.id !== selected?.id)
    if (selected && Number.isFinite(selected.lat)) list.push(selected)
    shown.current = list
    for (const s of list) {
      const style = s.id === selected?.id ? SELECTED : isFav(s.id) ? FAV : STOP
      L.circleMarker([s.lat, s.lon], { ...style, interactive: false }).addTo(stopLayer.current)
    }
  }, [moves, stops, selected, isFav])

  useEffect(() => {
    meLayer.current.clearLayers()
    if (!userPos) return
    const at = [userPos.lat, userPos.lon]
    if (userPos.accuracy) L.circle(at, { radius: userPos.accuracy, weight: 1, color: ME.fillColor, fillOpacity: 0.12, interactive: false }).addTo(meLayer.current)
    L.circleMarker(at, { ...ME, interactive: false }).addTo(meLayer.current)
  }, [userPos])

  // primera vez que hay posición útil: centrar en ella
  useEffect(() => {
    if (!autoCenter || memory.autoCentered) return
    memory.autoCentered = true
    map.current.setView([autoCenter.lat, autoCenter.lon], USER_ZOOM)
  }, [autoCenter, memory])

  // petición explícita del botón "mi posición"
  useEffect(() => {
    if (!centerOn) return
    memory.autoCentered = true
    map.current.setView([centerOn.lat, centerOn.lon], Math.max(map.current.getZoom(), USER_ZOOM))
    onCentered()
  }, [centerOn, onCentered, memory])

  // que la tarjeta inferior no tape la parada elegida
  useEffect(() => {
    if (selected && Number.isFinite(selected.lat)) {
      map.current.panInside([selected.lat, selected.lon], { paddingTopLeft: [30, 50], paddingBottomRight: [30, 230] })
    }
  }, [selected?.id])

  return (
    <>
      {/* isolation: los z-index de Leaflet (hasta 1000) no deben tapar la barra, el aviso ni la hoja */}
      {/* data-pointer: Leaflet enfoca el mapa por código al tocarlo; así el anillo de foco queda solo para teclado */}
      <div ref={el} className="map-canvas" role="application" aria-label="Mapa de paradas" style={{ height: 'var(--map-h, 60dvh)', position: 'relative', isolation: 'isolate', zIndex: 0 }}
        onPointerDown={(e) => { e.currentTarget.dataset.pointer = '' }}
        onKeyDown={(e) => { delete e.currentTarget.dataset.pointer }}
        onBlur={(e) => { delete e.currentTarget.dataset.pointer }}
      />
      {hint && <p className="map-hint" role="status">{hint}</p>}
    </>
  )
}
