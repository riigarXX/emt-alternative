// Geometría del autobús 3D: un urbano de piso bajo de 12 m hecho con primitivas
// (1 unidad = 1 m), sombreado toon y contorno negro por casco invertido.
// El morro mira a -Z, el lado derecho (puertas) es +X y el suelo es y = 0.
import {
  BackSide,
  BoxGeometry,
  BufferGeometry,
  CanvasTexture,
  CylinderGeometry,
  DataTexture,
  ExtrudeGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshToonMaterial,
  NearestFilter,
  PlaneGeometry,
  RedFormat,
  SRGBColorSpace,
  Shape,
  ShapeGeometry,
  Vector3,
  type Material,
  type Texture,
} from 'three'

// Todo lo que reserva memoria en GPU pasa por aquí para liberarlo de una vez.
export class Bag {
  private geos = new Set<BufferGeometry>()
  private mats = new Set<Material>()
  private texs = new Set<Texture>()
  geo<T extends BufferGeometry>(g: T) { this.geos.add(g); return g }
  mat<T extends Material>(m: T) { this.mats.add(m); return m }
  tex<T extends Texture>(t: T) { this.texs.add(t); return t }
  dispose() {
    this.geos.forEach((g) => g.dispose())
    this.mats.forEach((m) => m.dispose())
    this.texs.forEach((t) => t.dispose())
    this.geos.clear(); this.mats.clear(); this.texs.clear()
  }
}

export const LENGTH = 12
export const WIDTH = 2.55
const FLOOR = 0.32
const ROOF = 3.1
const BEVEL = 0.12

// Rampa toon de tres escalones (sombra, medio, luz) sin interpolar.
function toonRamp(bag: Bag) {
  const t = bag.tex(new DataTexture(new Uint8Array([70, 160, 255]), 3, 1, RedFormat))
  t.minFilter = NearestFilter
  t.magFilter = NearestFilter
  t.generateMipmaps = false
  t.needsUpdate = true
  return t
}

// Contorno: copia escalada de la malla con caras traseras en negro. Se escala por eje
// para que el grosor sea `t` metros en todas las direcciones y quede centrada.
function outline(mesh: Mesh, t: number, mat: Material) {
  const g = mesh.geometry
  g.computeBoundingBox()
  const bb = g.boundingBox
  if (!bb) return
  const size = bb.getSize(new Vector3())
  const c = bb.getCenter(new Vector3())
  const k = new Vector3(
    size.x > 0 ? (size.x + 2 * t) / size.x : 1,
    size.y > 0 ? (size.y + 2 * t) / size.y : 1,
    size.z > 0 ? (size.z + 2 * t) / size.z : 1,
  )
  const o = new Mesh(g, mat)
  o.scale.copy(k)
  o.position.set(c.x * (1 - k.x), c.y * (1 - k.y), c.z * (1 - k.z))
  mesh.add(o)
}

// Perfil lateral redondeado (más arriba que abajo), extruido a lo ancho con bisel.
function bodyGeometry() {
  const b = BEVEL
  const x0 = -LENGTH / 2 + b, x1 = LENGTH / 2 - b
  const v0 = FLOOR + b, v1 = ROOF - b
  const rt = 0.5, rb = 0.18
  const s = new Shape()
  s.moveTo(x0 + rb, v0)
  s.lineTo(x1 - rb, v0)
  s.quadraticCurveTo(x1, v0, x1, v0 + rb)
  s.lineTo(x1, v1 - rt)
  s.quadraticCurveTo(x1, v1, x1 - rt, v1)
  s.lineTo(x0 + rt, v1)
  s.quadraticCurveTo(x0, v1, x0, v1 - rt)
  s.lineTo(x0, v0 + rb)
  s.quadraticCurveTo(x0, v0, x0 + rb, v0)
  const g = new ExtrudeGeometry(s, {
    depth: WIDTH - 2 * b, bevelEnabled: true, bevelThickness: b, bevelSize: b, bevelSegments: 2, curveSegments: 6,
  })
  g.translate(0, 0, -(WIDTH - 2 * b) / 2)
  // el eje largo del perfil (+X) pasa a ser -Z: el morro queda en z = -6
  g.rotateY(Math.PI / 2)
  return g
}

// Estrella dentada con picos irregulares pero deterministas.
export function starGeometry(spikes: number, rOut: number, rIn: number, seed: number) {
  const s = new Shape()
  const n = spikes * 2
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + Math.sin(i * 12.9898 + seed) * 0.06
    const jitter = Math.abs(Math.sin((i + 1) * 78.233 + seed * 3.1))
    const r = i % 2 === 0 ? rOut * (0.86 + 0.14 * jitter) : rIn * (0.92 + 0.08 * jitter)
    const x = Math.cos(a) * r, y = Math.sin(a) * r
    if (i === 0) s.moveTo(x, y)
    else s.lineTo(x, y)
  }
  s.closePath()
  return new ShapeGeometry(s)
}

export interface BusModel {
  root: Group
  wheels: Mesh[]
  roofFlip: Group
  bodyMat: MeshToonMaterial
  signCanvas: HTMLCanvasElement
  roofCanvas: HTMLCanvasElement
  signTex: CanvasTexture
  roofTex: CanvasTexture
}

export function buildBus(bag: Bag, anisotropy: number): BusModel {
  const ramp = toonRamp(bag)
  const toon = (color: number) => bag.mat(new MeshToonMaterial({ color, gradientMap: ramp }))
  const bodyMat = toon(0xe0101a)
  const white = toon(0xf4f4f4)
  const glass = toon(0x121214)
  const tyre = toon(0x1a1a1a)
  const ink = bag.mat(new MeshBasicMaterial({ color: 0x000000, side: BackSide }))

  const root = new Group()
  const box = (w: number, h: number, d: number, mat: Material, x: number, y: number, z: number, parent: Group | Mesh = root) => {
    const m = new Mesh(bag.geo(new BoxGeometry(w, h, d)), mat)
    m.position.set(x, y, z)
    parent.add(m)
    return m
  }

  const body = new Mesh(bag.geo(bodyGeometry()), bodyMat)
  outline(body, 0.26, ink)
  root.add(body)

  // ruedas: neumático, tapacubos blanco y una barra negra para que se note el giro
  const wheelGeo = bag.geo(new CylinderGeometry(0.5, 0.5, 0.34, 18).rotateZ(Math.PI / 2))
  const hubGeo = bag.geo(new CylinderGeometry(0.26, 0.26, 0.04, 14).rotateZ(Math.PI / 2))
  const spokeGeo = bag.geo(new BoxGeometry(0.05, 0.46, 0.1))
  const wheels: Mesh[] = []
  for (const z of [-3.4, 2.7]) {
    for (const side of [-1, 1]) {
      const w = new Mesh(wheelGeo, tyre)
      w.position.set(side * (WIDTH / 2 - 0.12), 0.5, z)
      outline(w, 0.1, ink)
      const hub = new Mesh(hubGeo, white)
      hub.position.x = side * 0.18
      const spoke = new Mesh(spokeGeo, glass)
      spoke.position.x = side * 0.205
      w.add(hub, spoke)
      root.add(w)
      wheels.push(w)
    }
  }

  const sideX = WIDTH / 2 + 0.006
  // ventanillas en paños separados por montantes del color de la carrocería
  const panes = (side: number, from: number, to: number, count: number) => {
    const len = (to - from) / count
    for (let i = 0; i < count; i++) box(0.05, 1.15, len - 0.18, glass, side * sideX, 2.06, from + len * (i + 0.5))
  }
  const stripe = (side: number, from: number, to: number) =>
    box(0.04, 0.16, to - from, white, side * sideX, 1.3, (from + to) / 2)
  // lado izquierdo, corrido
  panes(-1, -5.4, 5.5, 6)
  stripe(-1, -5.7, 5.7)
  // lado derecho: tres puertas dobles (delantera, central y tras el eje trasero)
  const doors: [number, number][] = [[-5.75, -4.6], [-0.7, 0.7], [3.55, 4.75]]
  for (const [a, b] of doors) {
    box(0.05, 2.26, b - a, glass, sideX, 1.58, (a + b) / 2)
    box(0.06, 2.1, 0.06, white, sideX + 0.004, 1.58, (a + b) / 2)
  }
  panes(1, -4.45, -0.85, 2)
  panes(1, 0.85, 3.4, 2)
  panes(1, 4.9, 5.55, 1)
  stripe(1, -4.5, -0.75); stripe(1, 0.75, 3.45); stripe(1, 4.85, 5.7)

  // frontal: parabrisas, faros y letrero; trasera: luneta
  box(2.2, 1.22, 0.05, glass, 0, 1.52, -LENGTH / 2 - 0.006)
  box(0.42, 0.18, 0.05, white, -0.8, 0.62, -LENGTH / 2 - 0.006)
  box(0.42, 0.18, 0.05, white, 0.8, 0.62, -LENGTH / 2 - 0.006)
  box(1.9, 0.7, 0.05, glass, 0, 2.15, LENGTH / 2 + 0.006)

  const signCanvas = document.createElement('canvas')
  signCanvas.width = 256; signCanvas.height = 48
  const signTex = bag.tex(new CanvasTexture(signCanvas))
  signTex.colorSpace = SRGBColorSpace
  signTex.anisotropy = anisotropy
  const signMat = bag.mat(new MeshBasicMaterial({ map: signTex }))
  const front = new Mesh(bag.geo(new PlaneGeometry(2.0, 0.3).rotateY(Math.PI)), signMat)
  front.position.set(0, 2.3, -LENGTH / 2 - 0.035)
  const side = new Mesh(bag.geo(new PlaneGeometry(1.3, 0.24).rotateY(Math.PI / 2)), signMat)
  side.position.set(sideX + 0.03, 2.8, -3.0)
  root.add(front, side)

  // techo: placa con la línea (se lee desde arriba) y módulo de climatización
  const roofCanvas = document.createElement('canvas')
  roofCanvas.width = 256; roofCanvas.height = 128
  const roofTex = bag.tex(new CanvasTexture(roofCanvas))
  roofTex.colorSpace = SRGBColorSpace
  roofTex.anisotropy = anisotropy
  const roofFlip = new Group()
  roofFlip.position.set(0, ROOF + 0.012, -2.1)
  // el texto corre a lo largo del bus, hacia el morro, con la parte de arriba a su izquierda
  const plate = new Mesh(
    bag.geo(new PlaneGeometry(4.4, 2.0).rotateX(-Math.PI / 2).rotateY(Math.PI / 2)),
    bag.mat(new MeshBasicMaterial({ map: roofTex })),
  )
  roofFlip.add(plate)
  root.add(roofFlip)
  const ac = box(2.0, 0.34, 2.6, white, 0, ROOF + 0.17, 3.3)
  outline(ac, 0.12, ink)

  return { root, wheels, roofFlip, bodyMat, signCanvas, roofCanvas, signTex, roofTex }
}

// Sombra de contacto barata: un rectángulo negro translúcido en el suelo.
export function buildShadow(bag: Bag) {
  const m = new Mesh(
    bag.geo(new PlaneGeometry(WIDTH + 0.5, LENGTH + 0.5).rotateX(-Math.PI / 2)),
    bag.mat(new MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.3, depthWrite: false })),
  )
  m.position.y = 0.01
  return m
}
