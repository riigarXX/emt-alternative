// Tipos de dominio de la app y de las respuestas de la EMT (tal como llegan por nuestro proxy).

export interface LatLon {
  lat: number
  lon: number
}

// Posición del usuario según el GPS del dispositivo.
export interface GeoPos extends LatLon {
  accuracy?: number
}

export type GeoStatus = 'idle' | 'loading' | 'ok' | 'denied' | 'error' | 'unsupported'

export interface GeoState {
  status: GeoStatus
  pos: GeoPos | null
}

// Parada del listado (o favorito guardado, que no lleva coordenadas).
export interface Stop {
  id: string
  name: string
  lines: string[]
  lat?: number
  lon?: number
}

// Franja horaria en la que un favorito se destaca: mañana (6–12), tarde (12–20) y noche (20–6).
export type Slot = 'morning' | 'afternoon' | 'night'

// Favorito guardado: además de la parada, un nombre propio, las líneas que interesan y las franjas
// en las que se destaca arriba.
export interface Fav extends Stop {
  alias?: string
  onlyLines?: string[]
  slots?: Slot[]
}

// Aviso de llegada: una línea en una parada, a `minutes` o menos. `at` es cuándo se creó.
export interface ArrivalAlert {
  stopId: string
  stopName: string
  line: string
  minutes: number
  at: number
  push?: boolean // registrado en el servidor de avisos: llega también con la app cerrada
}

// Aviso programado (recurrente) guardado en el servidor de avisos: parada + línea + minutos, los
// días de la semana (bit 0 = lunes … bit 6 = domingo) y una ventana [start, end) en minutos del día
// en la hora de `tz`. `lastFiredOn` (AAAA-MM-DD local) es el último día en que avisó.
export interface Schedule {
  id: string
  stopId: string
  stopName: string
  line: string
  minutes: number
  days: number
  start: number
  end: number
  tz: string
  lastFiredOn: string | null
}

// Estación de BiciMAD. `bikes`: bicis disponibles; `docks`: anclajes libres; `total`: anclajes de la estación.
export interface BikeStation extends LatLon {
  id: string
  name: string
  address: string
  bikes: number
  docks: number
  total: number
  active: boolean
}

// Disponibilidad de bicis para colorear: ninguna, pocas o suficientes.
export type BikeLevel = 'empty' | 'low' | 'ok'

// Capa que se ve en Cercanas.
export type NearbyLayer = 'bus' | 'bike'

export type LocatedStop = Stop & LatLon
export type StopWithDist = LocatedStop & { dist: number }

export interface Arrival {
  eta: number // segundos
  dist: number // metros hasta la parada
  bus?: number | string // identificador del vehículo
  dest: string
  pos: LatLon | null // GPS del bus; null si la EMT no la da
  posType?: string // positionTypeBus de la EMT: "0" es la posición normal; el resto, sin documentar
  isHead?: boolean // isHead de la EMT (significado sin documentar: no se usa para decidir nada)
}

// { [línea]: los 2 próximos buses }
export type LineArrivals = Record<string, Arrival[]>

// Incidencia de la EMT (desvío, corte, obras) en una parada. `lines` vacío: afecta a la parada en general.
export interface Incident {
  id: string
  title: string
  description: string // texto plano, puede tener saltos de línea
  from?: number // ms
  to?: number // ms
  url?: string // solo http(s)
  lines: string[]
}

export interface StopArrivals {
  lines: LineArrivals
  incidents: Incident[]
}

// Si un refresco falla se conservan los últimos datos buenos (y su hora `t`) junto al error.
// `incidents` falta en lo que viene de la caché sin conexión.
export type ArrivalState =
  | { lines: LineArrivals; t: number; incidents?: Incident[]; error?: string }
  | { lines?: undefined; t?: undefined; error: string }

export interface RouteStop {
  id: string
  name: string
  pos: LatLon | null
}

// busIdx es la última parada que el bus ya ha pasado (-1 si no se sabe).
export interface RouteInfo {
  stops: RouteStop[]
  userIdx: number
  busIdx: number
}

export type Tab = 'favs' | 'search' | 'map' | 'go'

export interface RouteParams {
  stop: Stop
  line: string
  bus: Arrival
  dest: string
  t: number
}

export type LineDir = 1 | 2
export type LineViewMode = 'list' | 'map'

// Vista de una línea: sentido y modo elegidos viajan en la capa para sobrevivir a recargas y a volver.
export interface LineParams {
  line: string
  dir: LineDir
  view: LineViewMode
}

// Pantallas superpuestas guardadas en history.state.
export type Layer =
  | { type: 'stop'; tab: Tab; stop: Stop }
  | { type: 'peek'; tab: Tab; stop: Stop }
  | ({ type: 'route'; tab: Tab } & RouteParams)
  | ({ type: 'countdown'; tab: Tab } & RouteParams) // cuenta atrás a pantalla completa, encima del recorrido
  | ({ type: 'line'; tab: Tab } & LineParams)
  | { type: 'account'; tab: Tab }
  | { type: 'settings'; tab: Tab } // ajustes de la cuenta, encima de la hoja de cuenta

export interface MapMemory {
  view?: { center: [number, number]; zoom: number } | null
  autoCentered?: boolean
}

/* ---------- respuestas de la EMT (parciales: solo lo que se usa) ---------- */
export interface EmtEnvelope<T> {
  code?: string
  description?: string
  error?: string
  data?: T
}

export interface EmtGeometry {
  type?: string
  coordinates?: number[]
}

type EmtId = string | number

export interface EmtStopListItem {
  node?: EmtId
  stopId?: EmtId
  stop?: EmtId
  name?: string
  geometry?: EmtGeometry
  dataLine?: Array<string | { label?: string; line?: string }>
  lines?: Array<string | { label?: string; line?: string }>
}

export interface EmtArrive {
  line?: string
  bus?: number | string
  destination?: string
  estimateArrive?: number | string
  DistanceBus?: number | string
  positionTypeBus?: string | number
  isHead?: string | boolean
  geometry?: EmtGeometry
}

// Bloque de incidencias (con Text_IncidencesRequired_YN: 'Y'). Forma no garantizada: lo interpreta
// parseIncidents (src/lib/incidents.ts); habitualmente `Incident.ListaIncident.data[]`.
export type EmtArrivesData = Array<{ Arrive?: EmtArrive[]; Incident?: unknown }>

export interface EmtLineStop {
  stop?: EmtId
  node?: EmtId
  stopId?: EmtId
  name?: string
  geometry?: EmtGeometry
}

// Estación tal como la deja nuestro proxy (api/_bicimad.ts); se vuelve a validar al recibirla.
export interface EmtBikeStation {
  id?: unknown
  name?: unknown
  address?: unknown
  lat?: unknown
  lon?: unknown
  bikes?: unknown
  docks?: unknown
  total?: unknown
  active?: unknown
}

export type EmtLineStopsData = { stops?: EmtLineStop[] } | Array<EmtLineStop & { stops?: EmtLineStop[] }>
