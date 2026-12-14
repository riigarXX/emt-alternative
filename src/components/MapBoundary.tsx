import { Component, type ReactNode } from 'react'

// Si falla la descarga del módulo del mapa (sin red, o versión nueva desplegada) no debe caer la app.
export class MapBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  render() {
    if (!this.state.failed) return this.props.children
    return (
      <div className="err map-failed" role="alert">
        No se pudo cargar el mapa. Comprueba tu conexión.
        <button type="button" className="retry" onClick={() => window.location.reload()}>Recargar</button>
      </div>
    )
  }
}
