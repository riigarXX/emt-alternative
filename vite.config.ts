import { defineConfig, loadEnv, type Connect, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import { emtProxy, type Env } from './api/_emt.js'
import { geoProxy } from './api/_geo.js'

// En desarrollo, /api/emt/* y /api/geo los atienden los mismos proxies que usa Vercel en producción.
// Credenciales en un fichero .env.local (ver .env.example).
function emtDevApi(env: Env): Plugin {
  const mw: Connect.NextHandleFunction = async (req, res, next) => {
    const url = req.url ?? ''
    if (url === '/api/geo' || url.startsWith('/api/geo?')) {
      const { status, json } = await geoProxy(req.method, Object.fromEntries(new URL(url, 'http://dev').searchParams))
      res.statusCode = status
      res.setHeader('Content-Type', 'application/json')
      res.end(JSON.stringify(json))
      return
    }
    if (!url.startsWith('/api/emt/')) return next()
    let body = ''
    for await (const c of req) body += c
    let parsed: unknown
    try {
      parsed = body ? JSON.parse(body) : undefined
    } catch {
      res.statusCode = 400
      res.setHeader('Content-Type', 'application/json')
      res.end(JSON.stringify({ error: 'JSON no válido' }))
      return
    }
    const { status, json } = await emtProxy(req.method, url.split('?')[0].replace(/^\/api\/emt/, ''), parsed, env)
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
