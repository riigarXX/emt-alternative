import { geoProxy } from './_geo.js'

// Tipos mínimos de la petición/respuesta de una Vercel Function (Node).
interface VercelRequest {
  method?: string
  query: Record<string, string | string[] | undefined>
}
interface VercelResponse {
  setHeader(name: string, value: string): unknown
  status(code: number): { json(body: unknown): unknown }
}

// Las direcciones casi no cambian: un día en la CDN para consultas idénticas.
const CACHE = 'public, s-maxage=86400, stale-while-revalidate=604800'

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const { status, json, cache } = await geoProxy(req.method, req.query)
  res.setHeader('Cache-Control', cache && status === 200 ? CACHE : 'no-store')
  res.status(status).json(json)
}
