import { describe, expect, it } from 'vitest'
import { incidentsFor, parseIncidentDate, parseIncidents, plainText } from './incidents'
import type { Incident } from './types'

// Fechas en hora local: así los tests no dependen de la zona horaria de la máquina.
const at = (y: number, m: number, d: number, h = 0, mi = 0, s = 0) => new Date(y, m - 1, d, h, mi, s).getTime()
const NOW = at(2026, 12, 16, 10)
const KNOWN = ['5', '27', '34', 'N26']

const parse = (raw: unknown, known = KNOWN) => parseIncidents(raw, known, NOW)

describe('plainText', () => {
  it('solo cadenas y números', () => {
    expect(plainText(undefined)).toBe('')
    expect(plainText({})).toBe('')
    expect(plainText(27)).toBe('27')
  })

  it('quita etiquetas, conserva saltos de párrafo y compacta espacios', () => {
    expect(plainText('<p>Desv&iacute;o   por obras<br>en la <b>calle</b></p>')).toBe('Desvío por obras\nen la calle')
  })

  it('quita también el HTML que llega escapado', () => {
    expect(plainText('&lt;b&gt;Corte&lt;/b&gt; total')).toBe('Corte total')
  })

  it('elimina scripts y estilos con su contenido', () => {
    expect(plainText('<script>alert(1)</script>Hola<style>p{}</style>')).toBe('Hola')
  })

  it('decodifica entidades con nombre y numéricas; deja las desconocidas', () => {
    expect(plainText('Espa&ntilde;a &amp; &#225;&#xF1; &euro; &foo;')).toBe('España & áñ € &foo;')
  })
})

describe('parseIncidentDate', () => {
  it('dd/mm/aaaa y dd-mm-aaaa, con o sin hora', () => {
    expect(parseIncidentDate('20/12/2026')).toBe(at(2026, 12, 20))
    expect(parseIncidentDate('5-1-2027')).toBe(at(2027, 1, 5))
    expect(parseIncidentDate('20/12/2026 14:30')).toBe(at(2026, 12, 20, 14, 30))
    expect(parseIncidentDate('20/12/2026 14:30:15')).toBe(at(2026, 12, 20, 14, 30, 15))
  })

  it('como fin, una fecha sin hora vale hasta el final del día', () => {
    expect(parseIncidentDate('20/12/2026', true)).toBe(at(2026, 12, 20, 23, 59, 59))
    expect(parseIncidentDate('20/12/2026 08:00', true)).toBe(at(2026, 12, 20, 8))
  })

  it('aaaammdd y aaaa-mm-dd en hora local', () => {
    expect(parseIncidentDate('20261220')).toBe(at(2026, 12, 20))
    expect(parseIncidentDate('2026-12-20')).toBe(at(2026, 12, 20))
    expect(parseIncidentDate('2026-12-20', true)).toBe(at(2026, 12, 20, 23, 59, 59))
  })

  it('ISO con hora', () => {
    expect(parseIncidentDate('2026-12-20T10:00:00Z')).toBe(Date.UTC(2026, 11, 20, 10))
  })

  it('números en segundos o en milisegundos', () => {
    expect(parseIncidentDate(1_800_000_000)).toBe(1_800_000_000_000)
    expect(parseIncidentDate(1_800_000_000_000)).toBe(1_800_000_000_000)
    expect(parseIncidentDate('1800000000')).toBe(1_800_000_000_000)
  })

  it('valores no válidos', () => {
    for (const v of [undefined, null, '', '  ', 'mañana', '31/02/2026', '2026-13-01', 0, -5, NaN, {}]) {
      expect(parseIncidentDate(v)).toBeUndefined()
    }
  })
})

describe('parseIncidents', () => {
  const item = { guid: 'a1', title: 'Desvío línea 27', description: 'Por obras' }

  it('sin datos o sin bloque de incidencias: vacío', () => {
    expect(parse(null)).toEqual([])
    expect(parse('x')).toEqual([])
    expect(parse({})).toEqual([])
    expect(parse({ Arrive: [{ line: '27' }] })).toEqual([])
  })

  it('sin incidencias la EMT manda "Incident": {} (forma real): vacío, sin errores', () => {
    expect(parse({ Arrive: [{ line: '27' }], Incident: {} })).toEqual([])
    expect(parse({ Incident: {} })).toEqual([])
  })

  it('forma habitual: Incident.ListaIncident.data[] dentro de data[0]', () => {
    const r = parse({ Arrive: [], Incident: { ListaIncident: { data: [item] } } })
    expect(r).toEqual([{ id: 'a1', title: 'Desvío línea 27', description: 'Por obras', from: undefined, to: undefined, url: undefined, lines: ['27'] }])
  })

  it('el bloque de incidencias directamente, una lista o una sola incidencia', () => {
    expect(parse({ ListaIncident: { data: [item] } })).toHaveLength(1)
    expect(parse([item, { ...item, guid: 'b', title: 'Otra' }])).toHaveLength(2)
    expect(parse(item).map((i) => i.id)).toEqual(['a1'])
  })

  it('nombres de campo alternativos y sin distinguir mayúsculas', () => {
    const [i] = parse([{ ID: 7, Titulo: 'Corte', Descripcion: 'Calle cortada', FechaFin: '20/12/2026', MasInfo: 'https://emt.es/x' }])
    expect(i).toMatchObject({ id: '7', title: 'Corte', description: 'Calle cortada', to: at(2026, 12, 20, 23, 59, 59), url: 'https://emt.es/x' })
  })

  it('texto plano en título y descripción', () => {
    const [i] = parse([{ title: '<b>Desv&iacute;o</b>', description: '&lt;p&gt;Obras en&nbsp;Sol&lt;/p&gt;' }])
    expect(i.title).toBe('Desvío')
    expect(i.description).toBe('Obras en Sol')
  })

  it('sin título usa la descripción (recortada si es larga) y no la repite', () => {
    const [corta] = parse([{ description: 'Corte en Sol' }])
    expect(corta).toMatchObject({ title: 'Corte en Sol', description: '', id: 'corte en sol' })
    const larga = 'a'.repeat(200)
    const [i] = parse([{ description: larga }])
    expect(i.title).toHaveLength(90)
    expect(i.title.endsWith('…')).toBe(true)
    expect(i.description).toBe(larga)
  })

  it('sin descripción útil recurre a causa/efecto, salvo los que parecen códigos', () => {
    const [i] = parse([{ title: 'Aviso', description: '<p></p>', cause: 'OBRAS', effect: 'Desvío de itinerario' }])
    expect(i.description).toBe('Desvío de itinerario')
  })

  it('descarta las que no tienen título ni descripción', () => {
    expect(parse([{ title: '<br>', description: '  ' }, { guid: 'x' }])).toEqual([])
  })

  it('fechas de vigencia y descarte de las terminadas', () => {
    const r = parse([
      { guid: 'ayer', title: 'Terminó ayer', rssAfectaHasta: '15/12/2026' },
      { guid: 'hoy', title: 'Termina hoy', rssAfectaHasta: '16/12/2026' },
      { guid: 'hora', title: 'Terminó hace una hora', endDate: '16/12/2026 09:00' },
      { guid: 'fut', title: 'Futura', rssAfectaDesde: '2026-12-20', rssAfectaHasta: 1_900_000_000 },
      { guid: 'sin', title: 'Sin fechas' },
    ])
    expect(r.map((i) => i.id)).toEqual(['hoy', 'fut', 'sin'])
    expect(r[1]).toMatchObject({ from: at(2026, 12, 20), to: 1_900_000_000_000 })
  })

  it('solo URLs http(s), con entidades decodificadas', () => {
    const url = (u: unknown) => parse([{ title: 'x', url: u }])[0].url
    expect(url('https://www.emtmadrid.es/a?b=1&amp;c=2')).toBe('https://www.emtmadrid.es/a?b=1&c=2')
    expect(url(' http://emt.es ')).toBe('http://emt.es/')
    expect(url('javascript:alert(1)')).toBeUndefined()
    expect(url('ftp://emt.es/f')).toBeUndefined()
    expect(url('data:text/html,hola')).toBeUndefined()
    expect(url('no es una url')).toBeUndefined()
    expect(url(42)).toBeUndefined()
  })

  describe('líneas', () => {
    const lines = (o: object, known = KNOWN) => parse([{ title: 'Aviso', ...o }], known)[0].lines

    it('desde el campo de líneas, reconociendo las de la parada', () => {
      expect(lines({ lines: ['27', '034'] })).toEqual(['27', '34'])
      expect(lines({ lineas: '27, n26;5' })).toEqual(['27', 'N26', '5'])
      expect(lines({ affectedLines: [{ label: '27' }, { line: 5 }] })).toEqual(['27', '5'])
    })

    it('las que no tiene la parada se guardan en mayúsculas; lo que no es línea se ignora', () => {
      expect(lines({ lines: ['c1', 'Todas', '', null, '1234'] })).toEqual(['C1'])
    })

    it('sin repetir', () => {
      expect(lines({ lines: ['27', '027', '27'] })).toEqual(['27'])
    })

    it('desde el título, solo las de la parada', () => {
      expect(parse([{ title: 'Desvío en las líneas 27, 34 y N26' }])[0].lines).toEqual(['27', '34', 'N26'])
      expect(parse([{ title: 'LÍNEA 5: corte' }])[0].lines).toEqual(['5'])
      expect(parse([{ title: 'Obras en L. 27 / 34' }])[0].lines).toEqual(['27', '34'])
      expect(parse([{ title: 'Desvío línea 99' }])[0].lines).toEqual([])
      expect(parse([{ title: 'Desvío línea 27' }], [])[0].lines).toEqual([])
    })

    it('con campo de líneas no se mira el título', () => {
      expect(parse([{ title: 'Desvío línea 27', lines: ['5'] }])[0].lines).toEqual(['5'])
    })
  })

  it('quita duplicados por id y por título (sin distinguir mayúsculas)', () => {
    const r = parse([
      { guid: '1', title: 'Corte en Sol' },
      { guid: '1', title: 'Otro título' },
      { guid: '2', title: 'CORTE EN SOL' },
      { guid: '3', title: 'Desvío' },
    ])
    expect(r.map((i) => i.id)).toEqual(['1', '3'])
  })
})

describe('incidentsFor', () => {
  const inc = (id: string, lines: string[]): Incident => ({ id, title: id, description: '', lines })
  const list = [inc('general', []), inc('27', ['27']), inc('varias', ['5', 'N26'])]

  it('solo las que nombran alguna de las líneas', () => {
    expect(incidentsFor(list, ['27']).map((i) => i.id)).toEqual(['27'])
    expect(incidentsFor(list, ['N26', '27']).map((i) => i.id)).toEqual(['27', 'varias'])
  })

  it('las generales y una lista de líneas vacía no dan nada', () => {
    expect(incidentsFor(list, ['99'])).toEqual([])
    expect(incidentsFor(list, [])).toEqual([])
  })
})
