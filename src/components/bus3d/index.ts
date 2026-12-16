// Marcador 3D del autobús para el mapa en vivo (three.js, solo en el chunk diferido del mapa).
// Estética de cómic: sombreado toon, contorno negro grueso y un estallido rojo detrás.
// Si no hay WebGL, createBus3D devuelve null y el llamador sigue con el icono 2D.
import {
  AmbientLight,
  BoxGeometry,
  DirectionalLight,
  Group,
  Mesh,
  MeshBasicMaterial,
  OrthographicCamera,
  Scene,
  WebGLRenderer,
} from 'three'
import { drawRoof, drawSign } from './labels'
import { Bag, LENGTH, buildBus, buildShadow, starGeometry } from './model'

export type BusKind = 'day' | 'night' | 'special'
export interface Bus3DOptions {
  line: string          // etiqueta de la línea ("27", "N2")
  kind: BusKind         // tipo de línea (para el acento de color)
  heading: number       // rumbo en grados: 0 = norte, 90 = este (sentido horario), sobre un mapa con el norte arriba
  estimated: boolean    // posición estimada: aspecto atenuado/translúcido
  reducedMotion: boolean
}
export interface Bus3D {
  update(o: Partial<Bus3DOptions>): void   // cambios de rumbo animados con giro suave por el camino más corto
  setMoving(moving: boolean): void         // ruedas y vaivén solo si se mueve
  dispose(): void                          // libera renderer, geometrías, materiales, texturas, rAF y listeners
}

// lado en px CSS del contenedor cuadrado (clase .bus3d); su centro es el punto del bus
export const BUS3D_SIZE: number = 88

// medio lado del encuadre en metros: cabe el bus de 12 m en diagonal con el rebote de entrada
const VIEW = 9
const ELEVATION = (52 * Math.PI) / 180
const FRAME_MS = 1000 / 30

interface Palette { body: number; burst: number; core: number; label: string }
const PALETTES: Record<BusKind, Palette> = {
  day: { body: 0xe0101a, burst: 0xff1f2d, core: 0xa3000f, label: '#ff1f2d' },
  night: { body: 0x7c0a15, burst: 0x8e0d1c, core: 0x2c0308, label: '#d0142a' },
  special: { body: 0xe0101a, burst: 0xffc400, core: 0xff7a00, label: '#ffc400' },
}
const ESTIMATED: Palette = { body: 0x9a9a9a, burst: 0xa6a6a6, core: 0x6a6a6a, label: '#9a9a9a' }

// Líneas de velocidad detrás de la trasera: [x, y, largo, desfase, blanca]
const SPEED_LINES: [number, number, number, number, boolean][] = [
  [-1.75, 0.9, 3.2, 0, true],
  [1.8, 2.5, 2.6, 0.35, true],
  [-0.9, 3.4, 2.2, 0.6, false],
  [0.6, 1.5, 2.8, 0.15, false],
  [1.2, 0.6, 2.0, 0.8, true],
  [-1.4, 2.2, 2.4, 0.5, false],
]

const wrap180 = (d: number) => ((((d + 180) % 360) + 360) % 360) - 180

export function createBus3D(container: HTMLElement, o: Bus3DOptions): Bus3D | null {
  let renderer: WebGLRenderer
  try {
    renderer = new WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'low-power' })
  } catch {
    return null
  }
  const bag = new Bag()
  try {
    return mount(container, o, renderer, bag)
  } catch {
    bag.dispose()
    renderer.dispose()
    renderer.forceContextLoss()
    renderer.domElement.remove()
    return null
  }
}

function mount(container: HTMLElement, initial: Bus3DOptions, renderer: WebGLRenderer, bag: Bag): Bus3D {
  const opts: Bus3DOptions = { ...initial }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
  renderer.setSize(BUS3D_SIZE, BUS3D_SIZE)
  renderer.setClearColor(0x000000, 0)
  const canvas = renderer.domElement
  canvas.className = 'bus3d-canvas'
  canvas.setAttribute('aria-hidden', 'true')

  const scene = new Scene()
  // cámara ortográfica desde el sur, inclinada: el norte (-Z) queda arriba en pantalla
  const camera = new OrthographicCamera(-VIEW, VIEW, VIEW, -VIEW, 1, 80)
  camera.position.set(0, Math.sin(ELEVATION) * 30, Math.cos(ELEVATION) * 30)
  camera.lookAt(0, 0, 0)
  scene.add(new AmbientLight(0xffffff, 1.7))
  const sun = new DirectionalLight(0xffffff, 2.4)
  sun.position.set(-5, 10, 4)
  scene.add(sun)

  // estallido: siempre de cara a la cámara y pintado antes que todo lo demás
  const burst = new Group()
  burst.quaternion.copy(camera.quaternion)
  burst.position.copy(camera.position).normalize().multiplyScalar(-12)
  const flat = (color: number, order: number) => {
    const m = bag.mat(new MeshBasicMaterial({ color, depthTest: false, depthWrite: false }))
    return { m, order }
  }
  const starGeo = bag.geo(starGeometry(13, 7.0, 4.6, 1))
  const coreGeo = bag.geo(starGeometry(9, 4.4, 2.6, 7))
  const burstInk = flat(0x000000, -4)
  const burstWhite = flat(0xffffff, -3)
  const burstFill = flat(0xff1f2d, -2)
  const burstCore = flat(0xa3000f, -1)
  const outer = new Group()
  for (const [layer, scale] of [[burstInk, 1.12], [burstWhite, 1.05], [burstFill, 1]] as const) {
    const mesh = new Mesh(starGeo, layer.m)
    mesh.scale.setScalar(scale)
    mesh.renderOrder = layer.order
    outer.add(mesh)
  }
  const core = new Mesh(coreGeo, burstCore.m)
  core.renderOrder = burstCore.order
  burst.add(outer, core)
  scene.add(burst)

  // bus: rumbo (yaw) > entrada con muelle (pop) > vaivén al moverse (bob)
  const yaw = new Group()
  const pop = new Group()
  const bob = new Group()
  const anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy())
  const bus = buildBus(bag, anisotropy)
  bob.add(bus.root)
  pop.add(bob)
  yaw.add(buildShadow(bag), pop)
  scene.add(yaw)

  const lineGeo = bag.geo(new BoxGeometry(0.14, 0.14, 1))
  const lineWhite = bag.mat(new MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, depthWrite: false }))
  const lineBlack = bag.mat(new MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0, depthWrite: false }))
  const speedLines = SPEED_LINES.map(([x, y, len, phase, isWhite]) => {
    const m = new Mesh(lineGeo, isWhite ? lineWhite : lineBlack)
    m.position.set(x, y, 0)
    m.visible = false
    yaw.add(m)
    return { m, len, phase }
  })

  // estado animado
  let heading = opts.heading
  let moving = false
  let moveAmt = 0
  let popT = opts.reducedMotion ? Infinity : 0
  let time = 0
  let roofFlipped = false

  const paint = () => {
    const p = opts.estimated ? ESTIMATED : PALETTES[opts.kind]
    bus.bodyMat.color.setHex(p.body)
    burstFill.m.color.setHex(p.burst)
    burstCore.m.color.setHex(p.core)
    canvas.classList.toggle('is-estimated', opts.estimated)
    const label = opts.line.trim() || '?'
    drawSign(bus.signCanvas, label, p.label)
    drawRoof(bus.roofCanvas, label, p.label)
    bus.signTex.needsUpdate = true
    bus.roofTex.needsUpdate = true
  }

  // pone la escena en su estado para el instante actual
  const pose = (dt: number) => {
    time += dt
    const still = opts.reducedMotion
    if (still) heading = opts.heading
    else heading += wrap180(opts.heading - heading) * (1 - Math.exp(-dt * 7))
    heading = wrap180(heading)
    yaw.rotation.y = (-heading * Math.PI) / 180

    // la placa del techo se da la vuelta para que el número nunca quede boca abajo
    const s = Math.sin((heading * Math.PI) / 180)
    if (!roofFlipped && s < -0.15) roofFlipped = true
    else if (roofFlipped && s > 0.15) roofFlipped = false
    bus.roofFlip.rotation.y = roofFlipped ? Math.PI : 0

    moveAmt = still ? (moving ? 1 : 0) : moveAmt + ((moving ? 1 : 0) - moveAmt) * (1 - Math.exp(-dt * 5))

    if (popT < 1.4) popT += dt
    const t = Math.min(popT, 1.4)
    const spring = (k: number) => (k <= 0 ? 0 : 1 - Math.exp(-7 * k) * Math.cos(13 * k))
    const busScale = t >= 1.4 ? 1 : spring(t - 0.05)
    pop.scale.setScalar(Math.max(busScale, 0.001))
    pop.rotation.z = t >= 1.4 ? 0 : 0.45 * Math.exp(-6 * t) * Math.sin(13 * t)

    const beat = still ? 0 : Math.sin(time * (moving ? 7 : 3.5))
    const burstScale = (t >= 1.4 ? 1 : spring(t)) * (1 + 0.04 * beat)
    burst.scale.setScalar(Math.max(burstScale, 0.001))
    if (!still) {
      outer.rotation.z += dt * 0.35
      core.rotation.z -= dt * 0.55
    }

    const bounce = still ? 0 : Math.abs(Math.sin(time * 10))
    bob.position.y = moveAmt * 0.14 * bounce
    bob.rotation.x = still ? 0 : moveAmt * 0.03 * Math.sin(time * 10)
    bob.rotation.z = still ? 0 : moveAmt * 0.015 * Math.sin(time * 5)
    if (!still) for (const w of bus.wheels) w.rotation.x -= dt * 7 * moveAmt

    const show = moveAmt > 0.02
    lineWhite.opacity = moveAmt * 0.95
    lineBlack.opacity = moveAmt * 0.85
    for (const l of speedLines) {
      l.m.visible = show
      if (!show) continue
      const p = still ? l.phase : (time * 1.7 + l.phase) % 1
      l.m.position.z = LENGTH / 2 + 0.8 + p * 4.2
      l.m.scale.z = l.len * (1 - p * 0.7)
    }
  }

  const render = () => renderer.render(scene, camera)

  // bucle a ~30 fps, parado si la pestaña está oculta o el marcador no se ve
  let raf = 0
  let last = 0
  let onScreen = true
  let lost = false
  let disposed = false
  const io = typeof IntersectionObserver === 'function'
    ? new IntersectionObserver((entries) => {
        onScreen = entries[entries.length - 1]?.isIntersecting ?? onScreen
        sync()
      })
    : null
  const canRun = () =>
    !disposed && !lost && !opts.reducedMotion && !document.hidden && onScreen && (!io || container.isConnected)
  const frame = (now: number) => {
    if (!canRun()) { raf = 0; return }
    raf = requestAnimationFrame(frame)
    if (now - last < FRAME_MS - 2) return
    const dt = Math.min((now - last) / 1000, 0.1)
    last = now
    pose(dt)
    render()
  }
  const sync = () => {
    if (canRun()) {
      if (!raf) { last = performance.now(); raf = requestAnimationFrame(frame) }
    } else if (raf) {
      cancelAnimationFrame(raf)
      raf = 0
    }
  }
  const onVisibility = () => sync()
  const onLost = (e: Event) => { e.preventDefault(); lost = true; sync() }
  const onRestored = () => { lost = false; pose(0); render(); sync() }
  document.addEventListener('visibilitychange', onVisibility)
  canvas.addEventListener('webglcontextlost', onLost)
  canvas.addEventListener('webglcontextrestored', onRestored)

  paint()
  container.appendChild(canvas)
  io?.observe(container)
  pose(0)
  render()
  sync()

  return {
    update(patch) {
      if (disposed) return
      const prev = { ...opts }
      Object.assign(opts, patch)
      if (opts.line !== prev.line || opts.kind !== prev.kind || opts.estimated !== prev.estimated) paint()
      if (opts.reducedMotion) {
        popT = Infinity
        pose(0)
        render()
      }
      sync()
    },
    setMoving(m) {
      if (disposed || moving === m) return
      moving = m
      if (opts.reducedMotion) { pose(0); render() }
    },
    dispose() {
      if (disposed) return
      disposed = true
      if (raf) cancelAnimationFrame(raf)
      raf = 0
      io?.disconnect()
      document.removeEventListener('visibilitychange', onVisibility)
      canvas.removeEventListener('webglcontextlost', onLost)
      canvas.removeEventListener('webglcontextrestored', onRestored)
      scene.clear()
      bag.dispose()
      renderer.dispose()
      renderer.forceContextLoss()
      canvas.remove()
    },
  }
}
