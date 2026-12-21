import type { Bounds, Raster } from './paper'

export type RGB = [number, number, number]
export type Tone = { contrast: number; deyellow: number; sharpen: number; showThrough: boolean }
export type Ink = { black: number; bleed: number; pigment: number }

export const clamp = (x: number) => Math.max(0, Math.min(1, x))
export const light = (r: number, g: number, b: number) => (r * 3 + g * 6 + b) / 10

// Characterize the front ink separately from the light substrate. On warm
// stock, impressions showing through the sheet are often cool, low-density
// marks. A high proportion of real pigments vetoes that interpretation.
export function inkProfile({ data, width: w, height: h }: Raster, paper: RGB, frame: Bounds): Ink {
  const [red, green, blue] = paper
  const white = Math.max(1, light(...paper))
  const dark = new Uint32Array(256)
  let samples = 0,
    ink = 0,
    ghost = 0,
    color = 0
  const padX = (frame.right - frame.left) * 0.16
  const padY = (frame.bottom - frame.top) * 0.2
  for (let y = Math.ceil((frame.top + padY) * h); y < (frame.bottom - padY) * h; y += 3)
    for (let x = Math.ceil((frame.left + padX) * w); x < (frame.right - padX) * w; x += 3) {
      const p = (y * w + x) * 4
      const r = data[p],
        g = data[p + 1],
        b = data[p + 2]
      const v = light(r, g, b),
        rel = v / white
      if (rel < 0.81) {
        dark[Math.round(v)]++
        ink++
      }
      const cool = (red - blue) * rel - (r - b)
      if (rel > 0.73 && rel < 0.965 && cool > 10 && b > blue - 10) ghost++
      if (Math.abs(r - g - (red - green) * rel) > 34 || Math.abs(g - b - (green - blue) * rel) > 34) color++
      samples++
    }
  let black = 0,
    rank = ink * 0.085
  while (black < 255 && (rank -= dark[black]) > 0) black++
  const pigment = clamp((color / samples - 0.003) / 0.025)
  const bleed =
    clamp((ghost / samples - 0.004) / 0.021) *
    clamp((red - blue - 10) / 16) *
    clamp((ink / samples - 0.007) / 0.032) *
    clamp((0.51 - black / white) / 0.22) *
    (1 - pigment)
  return { black: Math.min(white * 0.57, black), bleed, pigment }
}

export function finishScan(
  { width: w, height: h, data }: Raster,
  paper: RGB,
  ink: Ink | undefined,
  options: Tone,
) {
  const [red, green, blue] = paper
  const white = Math.max(1, light(...paper))
  const strength = clamp(options.contrast / 100)
  const sharpness = ink ? clamp(options.sharpen / 100) : 0
  const bleed = options.showThrough && ink ? ink.bleed : 0
  // Age often yellows paper. Phone white balance can leave blue or
  // magenta instead. Use the measured paper as the neutral reference.
  const brightest = Math.max(red, green, blue)
  const cast = ink ? brightest - Math.min(red, green, blue) : Math.min(red, green) - blue
  const neutral = clamp(options.deyellow / 100) * clamp(cast / 5)
  if (!strength && !neutral && !bleed && !sharpness) return

  // Contrast is referenced to both the ink and the paper. A faded letter
  // needs a very different curve from one already close to solid black.
  const floor = (ink?.black ?? 0) * 0.79
  const gain = new Float32Array(256),
    lift = new Float32Array(256)
  const balance = new Float32Array(256)
  for (let v = 0; v < 256; v++) {
    const x = clamp((v - floor) / Math.max(1, white - floor))
    const s = clamp((x - 0.085) / 0.86)
    const t = s * s * (3 - 2 * s)
    const target = white * (0.16 * x + 0.84 * t)
    const delta = strength * (target - Math.min(v, white))
    gain[v] = 1 + Math.min(0, delta) / Math.max(1, v)
    lift[v] = Math.max(0, delta) + strength * t * (255 - brightest) * 0.92
    const rel = clamp(v / white)
    balance[v] = neutral * rel * clamp((rel - 0.07) / 0.38)
  }

  const addR = brightest - red,
    addG = brightest - green,
    addB = brightest - blue
  const radius = Math.max(1, Math.round(Math.max(w, h) / 1550))
  // Never sharpen paper grain. Keep an immutable luminance plane, threshold
  // weak fluctuations and cap overshoot on the light side of a stroke.
  const luma = sharpness && Math.max(w, h) > 500 ? new Uint8Array(w * h) : null
  if (luma)
    for (let i = 0; i < luma.length; i++)
      luma[i] = Math.round(light(data[i * 4], data[i * 4 + 1], data[i * 4 + 2]))
  const dy = radius * w
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const p = y * w + x,
        i = 4 * p
      let r = data[i],
        g = data[i + 1],
        b = data[i + 2]
      let v = luma ? luma[p] : Math.round(light(r, g, b))
      const rel = v / white
      const diff = Math.max(Math.abs(r - g - (red - green) * rel), Math.abs(g - b - (green - blue) * rel))
      if (bleed && rel > 0.69 && rel < 1) {
        // Real ink absorbs blue as well. Favor marks whose blue channel
        // stays close to the paper while their red channel falls away.
        const cool = (red - blue) * rel - (r - b)
        const mix =
          bleed *
          clamp((cool - 4) / 10) *
          clamp((b - blue + 16) / 11) *
          clamp((rel - 0.69) / 0.12) *
          clamp((1 - rel) * 27) *
          clamp((46 - diff) / 16)
        if (mix > 0) {
          r += (red - r) * mix
          g += (green - g) * mix
          b += (blue - b) * mix
          v = Math.round(light(r, g, b))
        }
      }
      // Scale the luminance without pushing colored inks through independent
      // channel curves. A yellow flower keeps its hue when the paper cools.
      const chroma = clamp((diff - 14) / 36)
      const neutralize = balance[v] * (1 - chroma)
      const k = gain[v] + (1 - gain[v]) * chroma * 0.74
      let offset = lift[v] * (1 - 0.86 * chroma)
      if (luma && rel < 0.985 && x >= radius && x < w - radius && y >= radius && y < h - radius) {
        const nearby =
          2 * (luma[p - radius] + luma[p + radius] + luma[p - dy] + luma[p + dy]) +
          luma[p - dy - radius] +
          luma[p - dy + radius] +
          luma[p + dy - radius] +
          luma[p + dy + radius]
        const detail = (12 * luma[p] - nearby) / 16
        const edge = clamp((Math.abs(detail) - 3.5) / 9) * clamp((1 - rel) * 6)
        offset += Math.max(-52, Math.min(27, detail)) * edge * sharpness * 1.42 * (1 - 0.7 * chroma)
      }
      data[i] = (r + neutralize * addR) * k + offset
      data[i + 1] = (g + neutralize * addG) * k + offset
      data[i + 2] = (b + neutralize * addB) * k + offset
    }
}
