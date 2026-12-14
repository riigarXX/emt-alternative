import { createRoot } from 'react-dom/client'
import App from './App'
import '@fontsource-variable/overpass'
import './styles.css'

const root = document.getElementById('root')
if (!root) throw new Error('Falta el elemento #root')
createRoot(root).render(<App />)

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}))
}
