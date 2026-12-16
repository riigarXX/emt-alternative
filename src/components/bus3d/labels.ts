// Letreros del autobús 3D dibujados en canvas: el número de línea en el frontal,
// el lateral y la placa del techo (la que se lee desde la vista cenital).

const FONT = '"Arial Black", "Helvetica Neue", Arial, system-ui, sans-serif'

// Tamaño de letra máximo que cabe en `maxW` sin pasar de `maxPx`.
function fitFont(ctx: CanvasRenderingContext2D, text: string, maxW: number, maxPx: number) {
  let px = maxPx
  ctx.font = `italic 900 ${px}px ${FONT}`
  const w = ctx.measureText(text).width
  if (w > maxW) {
    px = Math.max(10, Math.floor((px * maxW) / w))
    ctx.font = `italic 900 ${px}px ${FONT}`
  }
  return px
}

// Letrero de destino: franja negra, cuña de color a la izquierda y la línea en blanco.
export function drawSign(canvas: HTMLCanvasElement, line: string, accent: string) {
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  const { width: w, height: h } = canvas
  ctx.clearRect(0, 0, w, h)
  ctx.fillStyle = '#0b0b0b'
  ctx.fillRect(0, 0, w, h)
  ctx.fillStyle = accent
  ctx.beginPath()
  ctx.moveTo(0, 0)
  ctx.lineTo(h * 0.9, 0)
  ctx.lineTo(h * 0.45, h)
  ctx.lineTo(0, h)
  ctx.closePath()
  ctx.fill()
  ctx.fillStyle = '#fff'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  fitFont(ctx, line, w - h * 1.4, h * 0.78)
  ctx.fillText(line, w / 2 + h * 0.3, h / 2 + 1)
}

// Placa del techo: blanca con marco negro, losa negra inclinada y el número en blanco
// con una sombra desplazada del color de acento.
export function drawRoof(canvas: HTMLCanvasElement, line: string, accent: string) {
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  const { width: w, height: h } = canvas
  ctx.clearRect(0, 0, w, h)
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, w, h)
  ctx.lineWidth = h * 0.09
  ctx.strokeStyle = '#000'
  ctx.strokeRect(ctx.lineWidth / 2, ctx.lineWidth / 2, w - ctx.lineWidth, h - ctx.lineWidth)
  const skew = h * 0.22
  ctx.fillStyle = '#000'
  ctx.beginPath()
  ctx.moveTo(w * 0.1 + skew, h * 0.16)
  ctx.lineTo(w * 0.92, h * 0.12)
  ctx.lineTo(w * 0.9 - skew, h * 0.86)
  ctx.lineTo(w * 0.08, h * 0.84)
  ctx.closePath()
  ctx.fill()
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  const px = fitFont(ctx, line, w * 0.7, h * 0.66)
  const off = Math.max(2, px * 0.07)
  ctx.fillStyle = accent
  ctx.fillText(line, w / 2 + off, h / 2 + off + 2)
  ctx.fillStyle = '#fff'
  ctx.fillText(line, w / 2, h / 2 + 2)
}
