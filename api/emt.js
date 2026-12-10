import { emtProxy } from './_emt.js'

export default async function handler(req, res) {
  // Fuera de Next.js no hay rutas catch-all: el rewrite de vercel.json pasa la ruta en ?path=
  const path = '/' + [req.query.path ?? ''].flat().join('/')
  const { status, json, cache } = await emtProxy(req.method, path, req.body, process.env)
  res.setHeader(
    'Cache-Control',
    cache && status === 200 ? 'public, s-maxage=86400, stale-while-revalidate=604800' : 'no-store'
  )
  res.status(status).json(json)
}
