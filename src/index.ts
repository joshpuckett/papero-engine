// The synchronous browser entry point. The lower-level functions are useful
// when a whole book shares one layout, or when trying different settings.
import { measure } from './alignment'
import { defaults } from './defaults'
import { register } from './registration'
import { restore, surface, type Adjustments, type Override } from './restoration'

export { measure, defaults, register, restore }
export type { Analysis, Adjustments, Override } from './restoration'
export type { Registration, Size } from './registration'

/** Measure a smaller copy and keep the original pixels for rendering. */
export function analyzePage(source: HTMLCanvasElement) {
  const { width, height } = source
  if (!width || !height) throw new Error('Choose a page with nonzero dimensions.')
  const scale = Math.min(1, 1440 / Math.max(width, height))
  const ctx = surface(Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale)))
  try {
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(source, 0, 0, ctx.canvas.width, ctx.canvas.height)
    return measure(ctx.getImageData(0, 0, ctx.canvas.width, ctx.canvas.height))
  } finally {
    ctx.canvas.width = 0
  }
}

/** Return a new canvas. The input should be an opaque, readable 2D canvas. */
export function restorePage(
  source: HTMLCanvasElement,
  options: Partial<Adjustments> = {},
  override: Override = {},
) {
  const analysis = analyzePage(source)
  return restore(source, analysis, { ...defaults, ...options }, override, register([analysis])[0])
}
