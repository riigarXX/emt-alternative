import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import { emtProxy } from './api/_emt.js'

// En desarrollo, /api/emt/* lo atiende el mismo proxy que usa Vercel en producción.
// Credenciales en un fichero .env.local (ver .env.example).
function emtDevApi(env) {
  const mw = async (req, res, next) => {
    if (!req.url.startsWith('/api/emt/')) return next()
    let body = ''
    for await (const c of req) body += c
    const { status, json } = await emtProxy(req.method, req.url.split('?')[0].replace(/^\/api\/emt/, ''), body ? JSON.parse(body) : undefined, env)
    res.statusCode = status
    res.setHeader('Content-Type', 'application/json')
    res.end(JSON.stringify(json))
  }
  return {
    name: 'emt-dev-api',
    configureServer(s) { s.middlewares.use(mw) },
    configurePreviewServer(s) { s.middlewares.use(mw) },
  }
}

export default defineConfig(({ mode }) => ({
  plugins: [react(), emtDevApi(loadEnv(mode, process.cwd(), ''))],
}))
