// Incidencias de la EMT (desvíos, cortes, obras) que llegan con los tiempos de una parada.
// No hay documentación fiable de la forma exacta: se aceptan variantes razonables de los nombres de
// campo y se descarta lo que no tenga título ni descripción. Todo el texto sale plano (nunca HTML).
import type { Incident } from './types'

type Obj = Record<string, unknown>

const isObj = (v: unknown): v is Obj => Boolean(v) && typeof v === 'object' && !Array.isArray(v)

// Primer campo presente (no vacío) de entre varios nombres posibles, sin distinguir mayúsculas.
function pick(o: Obj, names: string[]): unknown {
  const lower = new Map(Object.keys(o).map((k) => [k.toLowerCase(), k]))
  for (const n of names) {
    const k = lower.get(n.toLowerCase())
    const v = k === undefined ? undefined : o[k]
    if (v !== undefined && v !== null && v !== '') return v
  }
  return undefined
}

const ROOT_KEYS = ['Incident', 'Incidents', 'Incidence', 'Incidences', 'Incidencias', 'ListaIncident']
const TITLE_KEYS = ['title', 'titulo', 'name', 'subject']
const DESC_KEYS = ['description', 'descripcion', 'summary', 'content', 'text', 'body']
const EXTRA_KEYS = ['cause', 'causa', 'effect', 'efecto']
const ID_KEYS = ['guid', 'id', 'incidentId', 'idIncident', 'idIncidencia', 'code']
const FROM_KEYS = ['rssAfectaDesde', 'rssFrom', 'startDate', 'dateFrom', 'fromDate', 'validFrom', 'start', 'from', 'inicio', 'fechaInicio']
const TO_KEYS = ['rssAfectaHasta', 'rssTo', 'endDate', 'dateTo', 'toDate', 'validTo', 'end', 'to', 'fin', 'fechaFin']
const URL_KEYS = ['moreInfo', 'url', 'link', 'rssLink', 'href', 'masInfo']
const LINE_KEYS = ['lines', 'line', 'lineas', 'linea', 'affectedLines', 'lineasAfectadas', 'rssLineas']

/* ---------- texto ---------- */
const NAMED: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ',
  aacute: 'á', eacute: 'é', iacute: 'í', oacute: 'ó', uacute: 'ú', uuml: 'ü', ntilde: 'ñ', ccedil: 'ç',
  Aacute: 'Á', Eacute: 'É', Iacute: 'Í', Oacute: 'Ó', Uacute: 'Ú', Uuml: 'Ü', Ntilde: 'Ñ', Ccedil: 'Ç',
  agrave: 'à', egrave: 'è', ograve: 'ò', iexcl: '¡', iquest: '¿', ordm: 'º', ordf: 'ª', deg: '°',
  euro: '€', laquo: '«', raquo: '»', ldquo: '“', rdquo: '”', lsquo: '‘', rsquo: '’', hellip: '…', ndash: '–', mdash: '—', middot: '·',
}

const fromCode = (n: number) => (Number.isFinite(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : '')

const decodeEntities = (s: string) =>
  s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) =>
    e[0] === '#' ? fromCode(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : Number(e.slice(1))) || m : NAMED[e] ?? m
  )

const stripTags = (s: string) =>
  s
    .replace(/<\s*(script|style)[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, ' ')
    .replace(/<\s*(br|\/p|\/div|\/li|\/h\d)\b[^>]*>/gi, '\n')
    .replace(/<[^>]*>/g, ' ')

// HTML a texto plano. Se quitan etiquetas antes y después de decodificar porque algunos feeds
// traen el HTML escapado (&lt;p&gt;). React lo pinta como texto, así que lo que quede es inofensivo.
export function plainText(v: unknown): string {
  if (typeof v !== 'string' && typeof v !== 'number') return ''
  return stripTags(decodeEntities(stripTags(String(v))))
    .split('\n')
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .join('\n')
}

/* ---------- fechas ---------- */
// ms desde epoch. Acepta números (s o ms), ISO, "dd/mm/aaaa[ hh:mm[:ss]]" y "aaaammdd".
// Una fecha sin hora usada como fin vale hasta el final de ese día.
export function parseIncidentDate(v: unknown, endOfDay = false): number | undefined {
  if (typeof v === 'number') return Number.isFinite(v) && v > 0 ? (v < 1e11 ? v * 1000 : v) : undefined
  if (typeof v !== 'string') return undefined
  const s = v.trim()
  if (!s) return undefined
  const local = (y: number, mo: number, d: number, h?: string, mi?: string, se?: string) => {
    const timed = h !== undefined
    const t = new Date(y, mo - 1, d, timed ? Number(h) : endOfDay ? 23 : 0, timed ? Number(mi ?? 0) : endOfDay ? 59 : 0, timed ? Number(se ?? 0) : endOfDay ? 59 : 0)
    return t.getFullYear() === y && t.getMonth() === mo - 1 && t.getDate() === d ? t.getTime() : undefined
  }
  let m = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})(?:[ T,]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/)
  if (m) return local(Number(m[3]), Number(m[2]), Number(m[1]), m[4], m[5], m[6])
  m = s.match(/^(\d{4})(\d{2})(\d{2})$/)
  if (m) return local(Number(m[1]), Number(m[2]), Number(m[3]))
  m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/)
  if (m) return local(Number(m[1]), Number(m[2]), Number(m[3]))
  if (/^\d+$/.test(s)) return parseIncidentDate(Number(s), endOfDay)
  const t = Date.parse(s)
  return Number.isFinite(t) ? t : undefined
}

/* ---------- líneas ---------- */
const LINE_TOKEN = /^[A-Za-z]{0,3}\d{1,3}[A-Za-z]?$/

// Etiqueta conocida de la parada que corresponde a `token` ("027" es la 27 si la parada no tiene una "027").
function knownLine(token: string, known: string[]): string | undefined {
  const t = token.trim().toUpperCase()
  const exact = known.find((k) => k.toUpperCase() === t)
  if (exact) return exact
  const strip = (x: string) => x.toUpperCase().replace(/^([A-Z]*)0+(?=\d)/, '$1')
  return known.find((k) => strip(k) === strip(t))
}

function explicitLines(v: unknown, known: string[]): string[] | undefined {
  const items = Array.isArray(v) ? v : typeof v === 'string' || typeof v === 'number' ? String(v).split(/[,;/\s]+/) : undefined
  if (!items) return undefined
  const out: string[] = []
  for (const it of items) {
    const raw = isObj(it) ? pick(it, ['label', 'line', 'linea', 'name']) : it
    const s = typeof raw === 'string' || typeof raw === 'number' ? String(raw).trim() : ''
    if (s && LINE_TOKEN.test(s)) out.push(knownLine(s, known) ?? s.toUpperCase())
  }
  return out
}

// "Línea 27", "L. 27", "líneas 27, 34 y N26": solo cuentan las etiquetas que tiene la parada.
const LINES_IN_TEXT = /\b(?:l[íi]neas?|L\.)\s*((?:[A-Za-z]{0,3}\d{1,3}[A-Za-z]?)(?:\s*(?:,|\by\b|\be\b|\/|-)\s*[A-Za-z]{0,3}\d{1,3}[A-Za-z]?)*)/gi

function linesInText(text: string, known: string[]): string[] {
  if (!known.length) return []
  const out: string[] = []
  for (const m of text.matchAll(LINES_IN_TEXT)) {
    for (const tok of m[1].split(/\s*(?:,|\by\b|\be\b|\/|-)\s*/i)) {
      const k = knownLine(tok, known)
      if (k) out.push(k)
    }
  }
  return out
}

/* ---------- normalización ---------- */
const looksLikeIncident = (o: Obj) => pick(o, TITLE_KEYS) !== undefined || pick(o, DESC_KEYS) !== undefined

// Recoge los objetos con pinta de incidencia bajo cualquier envoltorio (ListaIncident.data, item...).
function collect(node: unknown, out: Obj[], depth = 0) {
  if (depth > 5) return
  if (Array.isArray(node)) {
    for (const x of node) collect(x, out, depth + 1)
  } else if (isObj(node)) {
    if (looksLikeIncident(node)) out.push(node)
    else for (const v of Object.values(node)) collect(v, out, depth + 1)
  }
}

function safeUrl(v: unknown): string | undefined {
  if (typeof v !== 'string') return undefined
  try {
    const u = new URL(decodeEntities(v.trim()))
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.href : undefined
  } catch {
    return undefined
  }
}

const TITLE_MAX = 90
const isEnumLike = (s: string) => /^[A-Z0-9_]+$/.test(s)

function toIncident(o: Obj, known: string[]): Incident | null {
  let title = plainText(pick(o, TITLE_KEYS))
  let description = plainText(pick(o, DESC_KEYS))
  if (!description) {
    description = EXTRA_KEYS.map((k) => plainText(pick(o, [k]))).filter((s) => s && !isEnumLike(s)).join('\n')
  }
  if (!title && !description) return null
  if (!title) title = description.length > TITLE_MAX ? `${description.slice(0, TITLE_MAX - 1).trimEnd()}…` : description
  if (description === title) description = ''
  const rawId = pick(o, ID_KEYS)
  const lines = explicitLines(pick(o, LINE_KEYS), known) ?? linesInText(title, known)
  return {
    id: typeof rawId === 'string' || typeof rawId === 'number' ? String(rawId) : title.toLowerCase(),
    title,
    description,
    from: parseIncidentDate(pick(o, FROM_KEYS)),
    to: parseIncidentDate(pick(o, TO_KEYS), true),
    url: safeUrl(pick(o, URL_KEYS)),
    lines: [...new Set(lines)],
  }
}

/**
 * Incidencias de la respuesta de llegadas (`data[0]` de /arrives/, o directamente su bloque de
 * incidencias). `knownLines` son las líneas de la parada, para reconocerlas en los títulos.
 * Descarta las ya terminadas y las repetidas (mismo id o mismo título).
 */
export function parseIncidents(raw: unknown, knownLines: string[] = [], now = Date.now()): Incident[] {
  if (!raw || typeof raw !== 'object') return []
  let root: unknown = raw
  if (isObj(raw) && !looksLikeIncident(raw)) {
    root = pick(raw, ROOT_KEYS)
    if (root === undefined) return []
  }
  const found: Obj[] = []
  collect(root, found)
  const seenIds = new Set<string>()
  const seenTitles = new Set<string>()
  const out: Incident[] = []
  for (const o of found) {
    const inc = toIncident(o, knownLines)
    if (!inc || (inc.to !== undefined && inc.to < now)) continue
    const titleKey = inc.title.toLowerCase()
    if (seenIds.has(inc.id) || seenTitles.has(titleKey)) continue
    seenIds.add(inc.id)
    seenTitles.add(titleKey)
    out.push(inc)
  }
  return out
}

// Las que nombran alguna de estas líneas. Las generales (lines: []) se descartan a propósito: no sabemos si
// la EMT manda solo las de la parada o las de toda la red, y en ese caso serían ruido. parseIncidents las
// sigue devolviendo por si más adelante se decide mostrarlas.
export const incidentsFor = (list: Incident[], lines: string[]): Incident[] =>
  list.filter((i) => i.lines.some((l) => lines.includes(l)))
