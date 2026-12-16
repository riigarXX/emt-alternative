import { afterEach, describe, expect, it, vi } from 'vitest'
import { emtProxy } from './_emt'

const env = { EMT_CLIENT_ID: 'id', EMT_PASSKEY: 'key' }
const station = { id: 1, name: 'Sol', dock_bikes: 4, free_bases: 20, total_bases: 24, activate: 1, geometry: { coordinates: [-3.7, 40.41] } }

// Simula la EMT: el login siempre va bien y las estaciones responden con `stations`.
function mockEmt(stations: unknown, status = 200) {
  const fetchMock = vi.fn(async (url: string) => {
    const body = url.includes('/user/login/') ? { code: '01', data: [{ accessToken: 't', tokenSecExpiration: 3600 }] } : stations
    return new Response(JSON.stringify(body), { status })
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

afterEach(() => vi.unstubAllGlobals())

describe('emtProxy: estaciones de BiciMAD', () => {
  it('reduce la respuesta y pide caché corta', async () => {
    const f = mockEmt({ code: '00', data: [station] })
    const res = await emtProxy('GET', '/v1/transport/bicimad/stations/', undefined, env)
    expect(res.status).toBe(200)
    expect(res.cache).toBe('short')
    expect(res.json).toEqual({
      code: '00',
      data: [{ id: '1', name: 'Sol', address: '', lat: 40.41, lon: -3.7, bikes: 4, docks: 20, total: 24, active: true }],
    })
    expect(f.mock.calls.some(([u]) => String(u).endsWith('/v1/transport/bicimad/stations/'))).toBe(true)
  })

  it('sin estaciones o con código de error: error sin caché', async () => {
    mockEmt({ code: '00', data: [] })
    const empty = await emtProxy('GET', '/v1/transport/bicimad/stations/', undefined, env)
    expect(empty.status).toBe(502)
    expect(empty.cache).toBeUndefined()
    mockEmt({ code: '90', description: 'accessToken=secreto', data: [station] })
    const bad = await emtProxy('GET', '/v1/transport/bicimad/stations/', undefined, env)
    expect(bad.status).toBe(502)
    expect(JSON.stringify(bad.json)).not.toContain('secreto')
  })

  it('solo GET y sin rutas vecinas', async () => {
    mockEmt({ code: '00', data: [station] })
    expect((await emtProxy('POST', '/v1/transport/bicimad/stations/', {}, env)).status).toBe(405)
    expect((await emtProxy('GET', '/v1/transport/bicimad/stations/1/', undefined, env)).status).toBe(400)
    expect((await emtProxy('GET', '/v1/transport/bicimad/stations/%2e%2e/', undefined, env)).status).toBe(400)
  })
})
