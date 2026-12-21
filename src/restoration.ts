import { radians, type Analysis } from './alignment'
import { cleanPhoto, cleanScan, texture } from './clean'
import { activeLayout, type Registration } from './registration'
import { clamp, finishScan, type Tone } from './tone'
import { project, type Geometry } from './projection'

export type { Analysis }
export type Adjustments = Tone & {
  straighten: boolean
  center: boolean
  match: boolean
  clean: boolean
  strength: number
}
export type Override = { angle?: number; shift?: number }

export function surface(width: number, height: number) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) throw new Error('Can’t draw this page in your browser.')
  return ctx
}

function extendPaper(ctx: CanvasRenderingContext2D, analysis: Analysis) {
  const { paper, stock } = analysis
  ctx.fillStyle = 'rgb(' + paper.join(',') + ')'
  if (stock && stock.grain > 0.3) {
    const tile = surface(112, 112)
    const patch = tile.createImageData(112, 112)
    for (let i = 0; i < 112 * 112; i++) {
      const n = texture(i % 112, (i / 112) | 0, stock.grain * 0.52)
      for (let c = 0; c < 3; c++) patch.data[4 * i + c] = paper[c] + n
      patch.data[4 * i + 3] = 255
    }
    tile.putImageData(patch, 0, 0)
    ctx.fillStyle = ctx.createPattern(tile.canvas, 'repeat') ?? ctx.fillStyle
  }
  ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height)
}

export function position(analysis: Analysis, options: Adjustments, override: Override = {}) {
  const angle = override.angle ?? (options.straighten ? analysis.angle : 0)
  const frame = analysis.stock?.frame
  // Match the physical leaf independently of any extra centering of the ink.
  const paperCenter = frame && options.match && analysis.box ? (1 - frame.left - frame.right) * 50 : 0
  const shift =
    override.shift ?? (options.center ? (angle ? analysis.shift : analysis.unrotatedShift) : paperCenter)
  // For a rotation-only recovery the content may go all the way to the
  // edge. Fit all four corners into the output so signatures are preserved.
  const turn = Math.abs(angle) * radians
  const fit =
    !analysis.box && angle
      ? 1 / (Math.cos(turn) + Math.sin(turn) * Math.max(analysis.aspect, 1 / analysis.aspect))
      : 1
  return { angle, shift, fit }
}

// The thumbnail, the workspace view and the export all use this transform.
// Apply rotation, registration and scale in one resampling of the source.
export type Filter = { tone: Tone; geometry?: Geometry; cleanup?: number }

export function compose(
  source: HTMLCanvasElement,
  analysis: Analysis,
  options: Adjustments,
  override: Override = {},
  registration?: Registration,
  prepared?: HTMLCanvasElement,
) {
  const { width: w, height: h } = source
  const { angle, shift, fit } = position(analysis, options, override)
  const layout = activeLayout(options, registration)
  const factor = layout?.size ? layout.size.width / layout.size.height : w / h
  const edge = Math.max(w, h)
  const width = Math.max(1, Math.round(edge * Math.min(factor, 1)))
  const height = Math.max(1, Math.round(edge * Math.min(1 / factor, 1)))
  const rectify = !!(analysis.box && analysis.corners && options.straighten)
  const out = rectify ? surface(w, h) : surface(Math.max(1, width), Math.max(1, height))
  const strength = options.clean && analysis.stock ? clamp(options.strength / 100) : 0
  const amount = analysis.capture ? 0 : strength
  const cleanup = analysis.capture && rectify ? strength : 0
  let cleaned = prepared
  if (amount && !cleaned) {
    const pixels = source.getContext('2d')!.getImageData(0, 0, w, h)
    cleanScan(pixels, analysis)
    const copy = surface(w, h)
    copy.putImageData(pixels, 0, 0)
    cleaned = copy.canvas
  }
  const sx = layout?.width ?? fit,
    sy = layout?.height ?? fit
  const dx = (shift / 100) * width * (analysis.capture ? 1 : sx)
  const dy = (layout?.offset ?? 0) * height * sy
  if (rectify) {
    out.translate(w / 2, h / 2)
  } else {
    if (angle || dx || dy || sx < 1 || sy < 1) extendPaper(out, analysis)
    out.imageSmoothingQuality = 'high'
    out.translate(width / 2 + dx, height / 2 + dy)
    out.scale((width / w) * sx, (height / h) * sy)
    if (angle) out.rotate(angle * radians)
  }
  if (amount < 1) out.drawImage(source, -w / 2, -h / 2)
  if (amount && cleaned) {
    out.globalAlpha = amount
    out.drawImage(cleaned, -w / 2, -h / 2)
    if (!prepared) cleaned.width = 0
  }
  out.resetTransform()
  out.globalAlpha = 1
  const geometry = rectify ? { width, height, sx, sy, dx, dy, angle: angle * radians } : undefined
  const needsTone =
    options.contrast ||
    options.deyellow ||
    (analysis.ink && (options.sharpen || (options.showThrough && analysis.ink.bleed)))
  return {
    canvas: out.canvas,
    filter: geometry || needsTone ? { tone: options, geometry, cleanup } : undefined,
  }
}

export function finish(image: ImageData, analysis: Analysis, filter: Filter) {
  const output = filter.geometry ? project(image, analysis, filter.geometry) : image
  if (filter.cleanup && filter.geometry) cleanPhoto(output, analysis, filter.geometry, filter.cleanup)
  finishScan(output, analysis.paper, analysis.ink, filter.tone)
  return output
}

export function applyPixels(canvas: HTMLCanvasElement, pixels: ImageData) {
  if (canvas.width !== pixels.width) canvas.width = pixels.width
  if (canvas.height !== pixels.height) canvas.height = pixels.height
  canvas.getContext('2d')!.putImageData(pixels, 0, 0)
  return canvas
}

// Small, synchronous previews use the exact same operations as the worker.
export function restore(...args: Parameters<typeof compose>) {
  const { canvas, filter } = compose(...args)
  if (!filter) return canvas
  const image = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height)
  return applyPixels(canvas, finish(image, args[1], filter))
}
