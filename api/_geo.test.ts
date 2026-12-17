import { describe, expect, it, vi } from 'vitest'
import { cleanQuery, geoProxy, MAX_RESULTS, slimCandidates, slimPlace, titleCase } from './_geo'

// Forma real de /geocoder/api/geocoder/candidates (campos de más que la app no usa).
const portal = {
  id: '13.PV.MUN_280790753478',
  province: 'Madrid',
  provinceCode: '28',
  comunidadAutonoma: 'Comunidad de Madrid',
  comunidadAutonomaCode: '13',
  muni: 'Madrid',
  muniCode: '28079',
  type: 'portal',
  address: 'CALLE GRAN VIA 1, Madrid',
  postalCode: '28013',
  poblacion: 'Madrid',
  geom: null,
  tip_via: 'CALLE',
  lat: 40.41914742345374,
  lng: -3.69805664039224,
  portalNumber: 1,
  refCatastral: '0847106VK4704F',
  countryCode: '011',
}
const street = {
  ...portal,
  id: '280650000910',
  muni: 'Getafe',
  muniCode: '28065',
  type: 'callejero',
  address: 'CALLE PUERTA DEL SOL, Getafe',
  postalCode: '28905',
  lat: 0.0,
  lng: 0.0,
}
const landmark = {
  ...portal,
  id: 'BTN_283274',
  type: 'toponimo',
  address: 'Puerta del Sol, Madrid',
  postalCode: '28013 28014',
  lat: 40.41701149402313,
  lng: -3.703144448933812,
}
const elsewhere = { ...street, id: '390859000018', province: 'Cantabria', provinceCode: '39', muni: 'Suances' }

describe('slimPlace', () => {
  it('se queda con lo que usa la app', () => {
    expect(slimPlace(portal)).toEqual({
      id: '13.PV.MUN_280790753478',
      label: 'Calle Gran Via 1',
      sublabel: '28013 Madrid',
      type: 'portal',
      lat: 40.41914742345374,
      lon: -3.69805664039224,
    })
  })

  it('sin coordenadas (0, 0) quedan a null para resolverlas después', () => {
    expect(slimPlace(street)).toMatchObject({ label: 'Calle Puerta del Sol', sublabel: '28905 Getafe', lat: null, lon: null })
  })

  it('respeta las mayúsculas cuando el texto ya viene mezclado; primer código postal', () => {
    expect(slimPlace(landmark)).toMatchObject({ label: 'Puerta del Sol', sublabel: '28013 Madrid', type: 'toponimo' })
  })

  it('fuera de la provincia de Madrid, sin id o basura se descarta', () => {
    expect(slimPlace(elsewhere)).toBeNull()
    expect(slimPlace({ ...portal, id: '' })).toBeNull()
    expect(slimPlace({ ...portal, type: undefined })).toBeNull()
    expect(slimPlace(null)).toBeNull()
    expect(slimPlace([portal])).toBeNull()
  })

  it('coordenadas fuera de rango no valen', () => {
    expect(slimPlace({ ...portal, lat: 200 })).toMatchObject({ lat: null, lon: null })
    expect(slimPlace({ ...portal, lat: '40.4', lng: '-3.7' })).toMatchObject({ lat: 40.4, lon: -3.7 })
  })
})

describe('slimCandidates', () => {
  it('municipio de Madrid primero, sin repetidos ni de otras provincias', () => {
    const out = slimCandidates([street, portal, portal, elsewhere, landmark])
    expect(out.map((p) => p.id)).toEqual([portal.id, landmark.id, street.id])
  })

  it('como mucho MAX_RESULTS', () => {
    const many = Array.from({ length: 20 }, (_, i) => ({ ...portal, id: `p${i}` }))
    expect(slimCandidates(many)).toHaveLength(MAX_RESULTS)
  })

  it('sin datos: lista vacía', () => {
    expect(slimCandidates(undefined)).toEqual([])
    expect(slimCandidates({ error: 'x' })).toEqual([])
  })
})

describe('cleanQuery y titleCase', () => {
  it('limpia caracteres raros, espacios y longitud', () => {
    expect(cleanQuery('  gran   vía  1 ')).toBe('gran vía 1')
    expect(cleanQuery('<script>sol</script>')).toBe('script sol /script')
    expect(cleanQuery('ab')).toBeNull()
    expect(cleanQuery('%%%')).toBeNull()
    expect(cleanQuery(42)).toBeNull()
    expect(cleanQuery('a'.repeat(200))).toHaveLength(80)
  })

  it('tipo título con partículas en minúscula', () => {
    expect(titleCase('AVENIDA GRAN VIA DE HORTALEZA 1')).toBe('Avenida Gran Via de Hortaleza 1')
    expect(titleCase('CALLE PUERTA DEL SOL (DE LA)')).toBe('Calle Puerta del Sol (de la)')
    expect(titleCase('Ya Mezclado')).toBe('Ya Mezclado')
  })
})

const okFetch = (body: unknown) =>
  vi.fn(async (_url: string | URL | Request, _init?: RequestInit) => new Response(JSON.stringify(body), { status: 200 })) as unknown as typeof fetch & ReturnType<typeof vi.fn>

describe('geoProxy', () => {
  it('candidatos: filtra por provincia y no reenvía nada del usuario', async () => {
    const f = okFetch([portal, elsewhere])
    const r = await geoProxy('GET', { q: 'gran via 1' }, f)
    expect(r).toEqual({ status: 200, json: { data: [slimPlace(portal)] }, cache: true })
    const [url, init] = f.mock.calls[0] as [string, RequestInit]
    expect(url).toContain('/candidates?')
    expect(url).toContain('provincia_filter=Madrid')
    expect(url).toContain('q=gran+via+1')
    expect(Object.keys(init.headers as Record<string, string>).sort()).toEqual(['Accept', 'User-Agent'])
  })

  it('consulta corta: 400 sin llamar a CartoCiudad', async () => {
    const f = okFetch([])
    expect((await geoProxy('GET', { q: 'a' }, f)).status).toBe(400)
    expect(f).not.toHaveBeenCalled()
  })

  it('find: valida id y tipo, y exige coordenadas', async () => {
    const f = okFetch({ ...street, lat: 40.3, lng: -3.73 })
    const r = await geoProxy('GET', { id: street.id, type: 'callejero' }, f)
    expect(r).toMatchObject({ status: 200, cache: true, json: { data: { id: street.id, lat: 40.3, lon: -3.73 } } })
    expect((await geoProxy('GET', { id: '../x', type: 'callejero' }, f)).status).toBe(400)
    expect((await geoProxy('GET', { id: 'abc', type: 'otro' }, f)).status).toBe(400)
    expect((await geoProxy('GET', { id: 'abc', type: 'portal' }, okFetch(street))).status).toBe(404)
  })

  it('fallo de CartoCiudad: 502 sin caché; método no GET: 405; sin parámetros: 400', async () => {
    const down = vi.fn(async () => new Response('x', { status: 503 })) as unknown as typeof fetch
    expect(await geoProxy('GET', { q: 'gran via' }, down)).toMatchObject({ status: 502, cache: false })
    const broken = vi.fn(async () => { throw new Error('red') }) as unknown as typeof fetch
    expect(await geoProxy('GET', { q: 'gran via' }, broken)).toMatchObject({ status: 502, cache: false })
    expect((await geoProxy('POST', { q: 'gran via' }, okFetch([]))).status).toBe(405)
    expect((await geoProxy('GET', {}, okFetch([]))).status).toBe(400)
  })
})
