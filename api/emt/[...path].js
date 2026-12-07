import { emtProxy } from '../_emt.js'

export default async function handler(req, res) {
  const path = req.url.split('?')[0].replace(/^\/api\/emt/, '')
  const { status, json, cache } = await emtProxy(req.method, path, req.body, process.env)
  res.setHeader(
    'Cache-Control',
    cache && status === 200 ? 'public, s-maxage=86400, stale-while-revalidate=604800' : 'no-store'
  )
  res.status(status).json(json)
}
