import { surround } from './surround'
import { clamp, light, type RGB } from './tone'

export type Raster = { width: number; height: number; data: Uint8ClampedArray }
// A crop retains coordinates in the original scan for illumination and dewarping.
export type Region = { x: number; y: number; pageWidth: number; pageHeight: number }
export type Bounds = { left: number; top: number; right: number; bottom: number }
export type Paper = {
  color: RGB
  grain: number
  frame: Bounds
  rim?: Bounds
  field: Uint8Array
  folds: [Uint8Array | null, Uint8Array | null]
}

// Scanners often leave a few black pixels on every side. PDFs also place
// scans inside pure white bars. Only discard continuous strips connected to
// the outside, with a distinct transition across almost the entire side.
function rim(luma: Uint8Array, w: number, h: number) {
  function side(vertical: boolean, reverse: boolean) {
    const depth = vertical ? w : h,
      span = vertical ? h : w
    const lines = 72
    const tones = new Uint8Array(lines)
    let dark = false,
      bright = false
    for (let d = 0; d < depth * 0.055; d++) {
      const pos = reverse ? depth - 1 - d : d
      for (let i = 0; i < lines; i++) {
        const t = Math.floor(span * (0.06 + (0.88 * (i + 0.5)) / lines))
        tones[i] = luma[vertical ? t * w + pos : pos * w + t]
      }
      tones.sort()
      if (d === 0) {
        dark = tones[66] < 58
        bright = tones[4] === 255
        if (!dark && !bright) return 0
      }
      if ((dark && tones[2] < 135) || (bright && tones[4] >= 254)) continue
      if (d === 0 || (bright && (d < 2 || tones[46] > 250))) return 0
      return (d + (dark ? 1.4 : 0.8)) / depth
    }
    return 0
  }
  const left = side(true, false),
    right = 1 - side(true, true),
    top = side(false, false),
    bottom = 1 - side(false, true)
  if (left || right < 1 || top || bottom < 1) return { left, right, top, bottom }
}

function quantile(hist: Uint32Array, rank: number) {
  let i = 0
  while (i < 255 && (rank -= hist[i]) > 0) i++
  return i
}

export function sample({ width: w, height: h, data }: Raster, bounds?: Bounds) {
  const luma = new Uint8Array(w * h)
  const hist = new Uint32Array(256)
  // In a wide photo the paper can be portrait, with large blank bands on
  // either side of the rectified view. Exclude them from the color estimate.
  const dx = bounds ? bounds.right - bounds.left : 1
  const dy = bounds ? bounds.bottom - bounds.top : 1
  const left = w * ((bounds?.left ?? 0) + dx * 0.1)
  const right = w * ((bounds?.right ?? 1) - dx * 0.1)
  const top = h * ((bounds?.top ?? 0) + dy * 0.15)
  const bottom = h * ((bounds?.bottom ?? 1) - dy * 0.15)
  let count = 0
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const p = y * w + x,
        i = p * 4
      const value = Math.round(light(data[i], data[i + 1], data[i + 2]))
      luma[p] = value
      if (x > left && x < right && y > top && y < bottom) {
        hist[value]++
        count++
      }
    }
  }

  // Sample *actual* pixels near the light paper peak. Three independent
  // channel percentiles can yield a color that never occurs in the scan.
  const peak = quantile(hist, count * 0.78)
  const color: RGB = [0, 0, 0]
  let n = 0,
    variation = 0,
    white = 0,
    solid = 0
  for (let y = Math.ceil(top); y < bottom; y += 2) {
    for (let x = Math.ceil(left); x < right; x += 2) {
      const p = y * w + x
      if (
        luma[p] === luma[p - 1] &&
        luma[p] === luma[p - w] &&
        luma[p] === luma[p + w] &&
        luma[p] === luma[p + 1]
      )
        solid++
      if (Math.abs(luma[p] - peak) > 5) continue
      const i = p * 4
      for (let c = 0; c < 3; c++) color[c] += data[i + c]
      if (data[i] === 255 && data[i + 1] === 255 && data[i + 2] === 255) white++
      variation += Math.min(6, Math.abs(luma[p] - luma[p - 1]))
      n++
    }
  }
  for (let c = 0; c < 3; c++) color[c] = n ? Math.round(color[c] / n) : peak
  const grain = Math.min(3.4, (variation / Math.max(1, n)) * 1.25)
  const digital =
    solid > count * 0.132 ||
    (white > n * 0.84 && white > count * 0.055) ||
    (grain < 0.16 && n > count * 0.025)
  return { luma, color, grain, digital }
}

// Look for the physical leaf inside a matte. The scanner can be gray,
// black or colored. Require supporting evidence on two opposing edges.
function leaf(luma: Uint8Array, w: number, h: number, white: number) {
  const probe = (horizontal: boolean, reverse: boolean) => {
    const depth = horizontal ? h : w
    const span = horizontal ? w : h
    const samples = new Uint8Array(80)
    let start = 0,
      surface = 0,
      border = 0,
      lastShadow = 0,
      gap = 0,
      transition = 0,
      previous = 0
    const spanStart = Math.ceil(depth * 0.003)
    const run = Math.max(3, Math.round(depth * 0.005))
    for (let d = 0; d < depth * 0.26; d++) {
      const p = reverse ? depth - 1 - d : d
      for (let i = 0; i < samples.length; i++) {
        const q = Math.floor(span * (0.21 + (0.58 * i) / samples.length))
        samples[i] = luma[horizontal ? p * w + q : q * w + p]
      }
      samples.sort()
      const dark = samples[8],
        mid = samples[40],
        bright = samples[71]
      if (
        d >= spanStart &&
        d < spanStart + run &&
        mid < white * 0.88 &&
        (bright < 0.45 * white || bright - dark < 22)
      )
        border++
      if (d < depth * 0.072 && bright < white * 0.885) lastShadow = d + 1
      if (
        previous &&
        mid - previous > white * 0.058 &&
        bright - dark < 60 &&
        mid > white * 0.77 &&
        d < depth * 0.1
      )
        transition = d
      previous = mid
      if (dark > white * 0.855 && mid > white * 0.896 && bright > white * 0.9) {
        if (!surface) start = d
        surface++
      } else surface = 0
      if (surface >= run && (!gap || start <= lastShadow + 2 * run)) {
        gap = start + Math.round(run * 0.55)
        if (d > depth * 0.072) break
      }
      if (gap && d > depth * 0.075) break
    }
    if (transition && (!gap || (gap > depth * 0.18 && gap - transition > depth * 0.046)))
      gap = transition + Math.round(run * 0.55)
    if (!gap && lastShadow > depth * 0.012 && lastShadow < depth * 0.06 && border >= run * 0.72)
      gap = lastShadow
    return { matte: border >= run * 0.72 && gap > depth * 0.008, inset: gap / depth }
  }
  const top = probe(true, false),
    bottom = probe(true, true)
  const left = probe(false, false),
    right = probe(false, true)
  const framed = (top.matte && bottom.matte) || (left.matte && right.matte)
  const cut = (edge: typeof left) => (framed && (edge.matte || edge.inset < 0.093) ? edge.inset : 0)
  return { left: cut(left), top: cut(top), right: 1 - cut(right), bottom: 1 - cut(bottom) }
}

function hasPaper(raster: Raster, frame: Bounds, color: RGB) {
  const { width: w, height: h, data } = raster
  let matches = 0,
    total = 0,
    filled = 0
  for (let y = 0; y < 40; y++) {
    for (let x = 0; x < 40; x++) {
      const row = Math.floor((frame.top + ((frame.bottom - frame.top) * (y + 0.5)) / 40) * h)
      const col = Math.floor((frame.left + ((frame.right - frame.left) * (x + 0.5)) / 40) * w)
      const p = 4 * (row * w + col)
      const dist =
        Math.abs(data[p] - color[0]) + Math.abs(data[p + 1] - color[1]) + Math.abs(data[p + 2] - color[2])
      if (dist < 54) filled++
      if ((y < 2 || y > 37) && x >= 6 && x <= 33) {
        if (dist < 90) matches++
        total++
      }
    }
  }
  return matches >= 0.59 * total && filled > 0.28 * 1600
}

// A low-frequency RGB illumination field. Use only plausible bits of
// unprinted paper. Interpolate through ink and plates, never through a
// scanner surround. Sampling and correction use the same grid coordinates.
const across = 36,
  down = 48

function illumination({ width: w, height: h, data }: Raster, luma: Uint8Array, color: RGB, frame: Bounds) {
  const field = new Float32Array(across * down * 3)
  const weights = new Float32Array(across * down)
  const hist = new Uint32Array(256)
  const white = light(...color)
  for (let y = 0; y < down; y++) {
    const start = Math.max(Math.round(((y - 0.6) * h) / (down - 1)), Math.ceil(frame.top * h))
    const end = Math.min(Math.round(((y + 0.6) * h) / (down - 1)), Math.floor(frame.bottom * h))
    for (let x = 0; x < across; x++) {
      const left = Math.max(Math.round(((x - 0.6) * w) / (across - 1)), Math.ceil(frame.left * w))
      const right = Math.min(Math.round(((x + 0.6) * w) / (across - 1)), Math.floor(frame.right * w))
      if (end <= start || right <= left) continue
      const k = y * across + x
      hist.fill(0)
      let total = 0
      for (let row = start; row < end; row += 2) {
        for (let col = left; col < right; col += 2) {
          hist[luma[row * w + col]]++
          total++
        }
      }
      const ref = quantile(hist, total * 0.77)
      if (ref < white * 0.78 || ref > white + 23) continue
      let n = 0,
        r = 0,
        g = 0,
        b = 0
      for (let row = start; row < end; row += 2) {
        for (let col = left; col < right; col += 2) {
          const p = row * w + col
          if (Math.abs(luma[p] - ref) > 6) continue
          const i = 4 * p
          r += data[i]
          g += data[i + 1]
          b += data[i + 2]
          n++
        }
      }
      if (n < Math.max(3, total * 0.17)) continue
      r /= n
      g /= n
      b /= n
      const tint =
        Math.abs(r - g - ((color[0] - color[1]) * ref) / white) +
        Math.abs(g - b - ((color[1] - color[2]) * ref) / white)
      if (tint > 22) continue
      weights[k] = clamp(n / (0.52 * total))
      field[k * 3] = r
      field[k * 3 + 1] = g
      field[k * 3 + 2] = b
    }
  }
  // Distance-weighted interpolation avoids a halo around dense illustrations.
  const out = new Uint8Array(field.length)
  for (let y = 0; y < down; y++)
    for (let x = 0; x < across; x++) {
      let r = 0,
        g = 0,
        b = 0,
        sum = 0
      for (let j = Math.max(0, y - 4); j <= Math.min(down - 1, y + 4); j++) {
        for (let i = Math.max(0, x - 4); i <= Math.min(across - 1, x + 4); i++) {
          const k = j * across + i
          const d = (x - i) ** 2 + (y - j) ** 2
          const t = weights[k] / ((1 + d) * (1 + d))
          r += t * field[k * 3]
          g += t * field[k * 3 + 1]
          b += t * field[k * 3 + 2]
          sum += t
        }
      }
      const at = 3 * (y * across + x)
      const base = 0.04
      out[at] = Math.round((r + base * color[0]) / (sum + base))
      out[at + 1] = Math.round((g + base * color[1]) / (sum + base))
      out[at + 2] = Math.round((b + base * color[2]) / (sum + base))
    }
  return out
}

// The binding needs much finer sampling than the rest of the sheet. Track
// its changing position down the scan. A narrow moving average rejects dust.
// Bright paper immediately above and below a character reveals its exposure.
const columns = 192,
  rows = 72
export const foldWidth = 0.22

function binding(luma: Uint8Array, w: number, h: number, white: number, right: boolean, inset = 0) {
  const at = (d: number) => (right ? w - d - 1 : d)
  const pitch = (w * foldWidth) / (columns - 1)
  // Some scans include a bright sliver of the opposite page before the
  // crease. Look for a *broad* trough that persists down most of the page.
  // A single black rule or a letter cannot supply this evidence.
  const curves = new Uint8Array(columns * rows)
  const valleys = new Int16Array(rows).fill(-1)
  let shaded = 0,
    valleysFound = 0
  for (let j = 0; j < rows; j++) {
    const y = Math.round((j * h) / (rows - 1))
    const from = Math.max(1, y - Math.ceil(h * 0.018)),
      to = Math.min(h - 1, y + Math.ceil(h * 0.018))
    const line = curves.subarray(j * columns, (j + 1) * columns)
    for (let d = 0; d < columns; d++) {
      const x = at(Math.round(d * pitch))
      let peak = 0
      for (let p = from * w + x; p < to * w; p += w) {
        peak = Math.max(peak, luma[p - w] + 2 * luma[p] + luma[p + w])
      }
      line[d] = Math.round(peak / 4)
    }
    const first = Math.floor((inset * (columns - 1)) / foldWidth)
    const dim = line[first + 2] < white * 0.88 && line[first + 6] < white * 0.9
    if (dim) shaded++
    let valley = -1,
      low = white * 0.865
    for (let i = first; i < columns * 0.58; i++) {
      const v =
        (line[Math.max(0, i - 3)] + line[Math.max(0, i - 1)] + line[i] + line[i + 1] + line[i + 3]) / 5
      if (v < low && line[i + 6] < white * 0.94 && (i < first + 5 || line[i - 5] < white * 0.945)) {
        low = v
        valley = i
      }
      if (valley >= 0 && (v > low + white * 0.16 || v > white * 0.89)) break
    }
    if (valley >= 0 && (dim || low < white * 0.84) && line[valley + 60] > low + white * 0.105) {
      valleys[j] = valley
      valleysFound++
    }
  }
  if (shaded < rows * 0.48 && valleysFound < rows * 0.45) return null
  const map = new Uint8Array(columns * rows)
  const reliable = valleysFound >= rows * 0.42
  const good = Array.from(valleys)
    .filter((d) => d >= 0)
    .sort((a, b) => a - b)
  const center = good[Math.floor(good.length / 2)] ?? 0
  for (let j = 0; j < rows; j++) {
    const curve = curves.subarray(j * columns, (j + 1) * columns)
    const nearby = Array.from(valleys.subarray(Math.max(0, j - 4), j + 5))
      .filter((d) => d >= 0)
      .sort((a, b) => a - b)
    let median = nearby[Math.floor(nearby.length / 2)] ?? center
    if (nearby.length === 0) {
      for (let gap = 5; gap < rows; gap++) {
        const adjacent = valleys[j - gap] >= 0 ? valleys[j - gap] : valleys[j + gap]
        if (adjacent >= 0) {
          median = adjacent
          break
        }
      }
    }
    // Reject an outlying stem crossing the fold. The path can tilt or bow,
    // but cannot jump sideways by a character from one strip to the next.
    const observed = valleys[j]
    let trough = reliable
      ? Math.abs(observed - median) < 6 && observed >= 0
        ? observed
        : median
      : Math.floor((inset * (columns - 1)) / foldWidth)
    if (trough > 0 && curve[trough] < white * 0.32) trough = Math.max(0, trough - 2)
    let bg = 0
    for (let d = trough; d < columns; d++) {
      bg = Math.max(bg - 0.3, curve[d])
      map[j * columns + d] = Math.round(bg)
    }
  }
  // When a heavy stem spans a whole sampling window the local estimate
  // falls to black. Bridge that interruption with the fold on both sides.
  const stable = map.slice()
  const neighbors = new Uint8Array(7)
  for (let j = 3; j < rows - 3; j++)
    for (let d = 0; d < columns; d++) {
      const k = j * columns + d
      for (let i = 0; i < 7; i++) neighbors[i] = map[k + (i - 3) * columns]
      neighbors.sort()
      const median = neighbors[3]
      if (map[k] < median - 9 || (map[k] > median + 13 && median < white * 0.46)) stable[k] = median
    }
  return stable
}

// A camera page has already been located by its four physical edges.
// Running the scanner-bed detector again here can discard a shaded sheet
// or mistake an inset letter, photo or form for the edge of the paper.
export function photographedPaper(raster: Raster, bounds: Bounds): Paper | null {
  const { luma, color, grain } = sample(raster, bounds)
  if (light(...color) < 122 || Math.max(...color) - Math.min(...color) > 94) return null
  return {
    color,
    grain,
    frame: { left: 0, right: 1, top: 0, bottom: 1 },
    folds: [null, null],
    field: illumination(raster, luma, color, bounds),
  }
}

export function describe(raster: Raster, luma: Uint8Array, color: RGB, grain: number): Paper | null {
  const white = light(...color)
  const { width: w, height: h } = raster
  if (white < 112 || Math.min(...color) < 65 || Math.max(...color) - Math.min(...color) > 105) return null
  const initial = leaf(luma, w, h, white)
  let frame = surround(raster, luma, white, initial)
  const originalColor = color
  if (frame.right - frame.left < 0.78 || frame.bottom - frame.top < 0.7) {
    // Re-estimate the paper only within the actual leaf. The scanner lid
    // can be brighter than every pixel in the book, or almost pitch black.
    const x0 = Math.ceil(w * frame.left),
      x1 = Math.floor(w * frame.right)
    const y0 = Math.ceil(h * frame.top),
      y1 = Math.floor(h * frame.bottom)
    const hist = new Uint32Array(256)
    let count = 0
    for (let y = y0; y < y1; y += 3) {
      for (let x = x0; x < x1; x += 3) {
        hist[luma[y * w + x]]++
        count++
      }
    }
    const peak = quantile(hist, count * 0.84)
    const rgb: RGB = [0, 0, 0]
    let n = 0
    for (let y = y0; y < y1; y += 3) {
      for (let x = x0; x < x1; x += 3) {
        const k = y * w + x
        if (Math.abs(luma[k] - peak) > 4) continue
        for (let c = 0; c < 3; c++) rgb[c] += raster.data[4 * k + c]
        n++
      }
    }
    if (n) color = [Math.round(rgb[0] / n), Math.round(rgb[1] / n), Math.round(rgb[2] / n)]
  }
  // A saturated banner is artwork, not a scanner surround.
  for (const y of [Math.floor(h * 0.008), Math.floor(h * 0.992)]) {
    let brightColor = 0
    for (let j = 0; j < 40; j++) {
      const p = (y * w + Math.floor(((j + 0.5) * w) / 40)) * 4
      const [r, g, b] = [raster.data[p], raster.data[p + 1], raster.data[p + 2]]
      if (Math.max(r, g, b) - Math.min(r, g, b) > 105) brightColor++
    }
    if (brightColor > 24) return null
  }
  if (!hasPaper(raster, frame, color)) {
    // Ornamental black frames can resemble a cover. Never cut to their
    // interior when the outer margin itself is well-supported paper.
    if (frame === initial || !hasPaper(raster, initial, originalColor)) return null
    frame = initial
    color = originalColor
  }
  const field = illumination(raster, luma, color, frame)
  const trim = rim(luma, w, h)
  const folds: Paper['folds'] = [
    frame.left ? null : binding(luma, w, h, white, false, trim?.left),
    frame.right < 1 ? null : binding(luma, w, h, white, true, 1 - (trim?.right ?? 1)),
  ]
  return { color, grain, frame, field, folds, rim: trim }
}

export function interpolateFold(map: Uint8Array, x: number, y: number) {
  const xx = (x / foldWidth) * (columns - 1)
  const yy = y * (rows - 1)
  const col = Math.min(columns - 2, xx | 0),
    row = Math.min(rows - 2, yy | 0)
  const p = row * columns + col
  const a = map[p] + (map[p + 1] - map[p]) * (xx - col)
  const b = map[p + columns] + (map[p + columns + 1] - map[p + columns]) * (xx - col)
  return a + (b - a) * (yy - row)
}

// Expand one row at a time. Even a long book only retains the small grids.
export function paperRow(
  field: Uint8Array,
  y: number,
  buffer: Float32Array,
  start = 0,
  width = buffer.length / 3,
) {
  const yy = y * (down - 1)
  const j = Math.min(yy | 0, down - 2)
  const v = yy - j
  const step = (across - 1) / width
  let xx = step * (start + 0.5)
  // A span shares the same two pairs of grid points. Interpolate their
  // endpoints once instead of sampling the four corners for every pixel.
  for (let p = 0; p < buffer.length;) {
    const col = Math.min(across - 2, xx | 0)
    const k = (j * across + col) * 3,
      l = k + across * 3
    const r = field[k] + v * (field[l] - field[k])
    const g = field[k + 1] + v * (field[l + 1] - field[k + 1])
    const b = field[k + 2] + v * (field[l + 2] - field[k + 2])
    const dr = field[k + 3] + v * (field[l + 3] - field[k + 3]) - r
    const dg = field[k + 4] + v * (field[l + 4] - field[k + 4]) - g
    const db = field[k + 5] + v * (field[l + 5] - field[k + 5]) - b
    do {
      buffer[p++] = r + (xx - col) * dr
      buffer[p++] = g + (xx - col) * dg
      buffer[p++] = b + (xx - col) * db
      xx += step
    } while (p < buffer.length && xx < col + 1)
  }
}
