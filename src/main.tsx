import { createRoot } from 'react-dom/client'
import App from './App'
import { initInstall } from './hooks/useInstallPrompt'
import '@fontsource/anton/latin-400.css'
import './styles.css'

// antes de pintar nada: beforeinstallprompt puede llegar muy pronto y no se repite
initInstall()

const root = document.getElementById('root')
if (!root) throw new Error('Falta el elemento #root')
createRoot(root).render(<App />)

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}))
}
