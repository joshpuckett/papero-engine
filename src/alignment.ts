import { plate } from './plate'
import { findSheet, type Sheet } from './sheet'
import { project } from './projection'
import { measureRules, type Corners } from './rules'
import {
  describe,
  foldWidth,
  interpolateFold,
  paperRow,
  photographedPaper,
  sample,
  type Bounds,
  type Paper,
  type Raster,
} from './paper'
import { clamp, inkProfile, light, type Ink, type RGB } from './tone'

export const radians = Math.PI / 180
export type Analysis = {
  angle: number
  shift: number
  unrotatedShift: number
  review: boolean
  paper: RGB
  stock: Paper | null
  ink?: Ink
  print?: Bounds
  box?: Bounds
  ruled?: boolean
  capture?: Sheet['capture']
  corners?: Corners
  aspect: number
}

// Align sub-pixel crossings at the start and end of strokes. Keep the two
// polarities separate so a row of hairlines scores as well as bold type.
// Horizontal text has priority. A ruled frame can supply a second estimate.
function axis(
  lightness: Uint8Array,
  w: number,
  h: number,
  vertical: boolean,
  region: Bounds,
  checking?: number,
) {
  const span = vertical ? h : w,
    depth = vertical ? w : h
  const step = Math.max(1, Math.round(span / 480))
  const stride = vertical ? 1 : w
  const start = Math.max(1, Math.ceil((vertical ? region.left : region.top) * depth))
  const end = Math.min(depth - 1, Math.floor((vertical ? region.right : region.bottom) * depth))
  const first = Math.ceil((vertical ? region.top : region.left) * span)
  const last = Math.floor((vertical ? region.bottom : region.right) * span)
  const pad = Math.ceil(span * (vertical ? 0.065 : 0.17)) + 4,
    length = depth + pad * 2
  const along: number[] = [],
    across: number[] = []
  for (let j = first; j < last; j += step) {
    let p = vertical ? j * w + start : start * w + j
    for (let k = start; k < end; k++, p += stride) {
      const a = lightness[p - stride],
        b = lightness[p]
      if (a < 158 === b < 158 || Math.abs(a - b) < 15) continue
      along.push((j - span / 2) * (vertical ? -1 : 1))
      across.push(k - 1 + (158 - a) / (b - a) + pad + (b > a ? length : 0))
    }
  }
  if (along.length < 150) return null
  const projection = new Float32Array(2 * length)
  const xs = Float32Array.from(along),
    ys = Float32Array.from(across)
  const skip = Math.max(1, xs.length / 21000)
  function score(degrees: number) {
    projection.fill(0)
    const slope = Math.tan(degrees * radians)
    for (let i = 0; i < xs.length; i += skip) {
      const row = ys[i | 0] + xs[i | 0] * slope
      const k = row | 0
      projection[k] += 1 - (row - k)
      projection[k + 1] += row - k
    }
    let sum = 0
    for (let i = 1; i < projection.length; i++) sum += projection[i] * (projection[i] + projection[i - 1])
    return sum
  }
  const scores: number[] = []
  let best = 0,
    base = 0
  for (let i = -50; i <= 50; i++) {
    const value = score(i / 10)
    scores.push(value)
    if (value > best) {
      best = value
      base = i / 10
    }
  }
  const zero = scores[50]
  const typical = scores.slice().sort((a, b) => a - b)[50]
  // Most scanner skew is small. Open up the search for a sheet placed
  // diagonally on the glass only when the first peak is weak or truncated.
  // Require much stronger evidence outside the ordinary deskew range.
  const wide: { degrees: number; value: number }[] = []
  const wideSearch = checking === undefined || Math.abs(checking) >= 4.7
  if (!vertical && wideSearch && (Math.abs(base) >= 4.7 || best < typical * 1.32)) {
    for (let k = 26; k <= 90; k++) {
      for (const degrees of [-k / 5, k / 5]) {
        const value = score(degrees)
        wide.push({ degrees, value })
        if (value > best) {
          best = value
          base = degrees
        }
      }
    }
  }
  let angle = base
  for (let k = -10; k <= 10; k++) {
    const a = base + k / 100,
      value = score(a)
    if (value > best) {
      best = value
      angle = a
    }
  }
  let runner = Math.max(...scores.filter((_, i) => Math.abs(i / 10 - 5 - angle) > 0.45))
  for (const { degrees, value } of wide) {
    if (Math.abs(degrees - angle) > 0.45) runner = Math.max(runner, value)
  }
  const gain = best / zero
  const confidence = best / typical
  const distinct = best / runner
  if (
    checking === undefined &&
    Math.abs(angle) >= 4.99 &&
    (vertical || Math.abs(angle) >= 17.98 || confidence < 1.58 || gain < 1.4 || distinct < 1.18)
  )
    return null
  if (confidence < 1.08 || distinct < 1.018) return null
  return { angle, confidence, gain, distinct }
}

function angleOf(lightness: Uint8Array, w: number, h: number, frame: Bounds) {
  const region = {
    top: Math.max(0.034, frame.top + 0.016),
    bottom: Math.min(0.966, frame.bottom - 0.016),
    left: Math.max(0.065, frame.left + 0.014),
    right: Math.min(0.935, frame.right - 0.014),
  }
  const horizontal = axis(lightness, w, h, false, region)
  const vertical = axis(lightness, w, h, true, region)
  // Sideways newspaper columns have weak horizontal runs. Independent
  // agreement between both axes is better evidence than either score alone.
  if (
    horizontal &&
    vertical &&
    Math.abs(horizontal.angle - vertical.angle) < 0.24 &&
    vertical.confidence > 1.23 &&
    vertical.distinct > 1.08 &&
    horizontal.gain > 1.025 &&
    horizontal.confidence < 1.2
  )
    return Number(horizontal.angle.toFixed(2))
  let chosen = horizontal
  if (
    vertical &&
    vertical.confidence > 1.32 &&
    vertical.distinct > 1.09 &&
    (!horizontal || (horizontal.confidence < 1.25 && vertical.confidence > horizontal.confidence * 1.5))
  )
    chosen = vertical
  if (!chosen || chosen.gain < 1.009 || (chosen.confidence < 1.15 && chosen.distinct < 1.055)) return 0
  if (Math.abs(chosen.angle) > 1.2 && chosen.confidence < 1.22 && chosen.distinct < 1.1) return 0
  // On collages a single slanted card can dominate the entire projection.
  // Large rotations should be supported in separate parts of the sheet.
  if (Math.abs(chosen.angle) > 2 && chosen.distinct < 1.42) {
    const range = region.bottom - region.top
    let agreement = 0,
      conflict = 0
    for (let j = 0; j < 3; j++) {
      const band = axis(
        lightness,
        w,
        h,
        chosen === vertical,
        {
          ...region,
          top: region.top + (range * j) / 3,
          bottom: region.top + (range * (j + 1)) / 3,
        },
        chosen.angle,
      )
      if (!band || band.confidence < 1.13) continue
      if (Math.abs(band.angle - chosen.angle) < 0.45) agreement++
      else if (band.confidence > 1.28 && Math.abs(band.angle - chosen.angle) > 1.4) conflict++
    }
    if (agreement < 2 || conflict) return 0
  }
  return Number(chosen.angle.toFixed(2))
}

// Build a measurement mask only. Small components are excluded from the
// measurements, never painted over in the scan itself.
function findInk(raster: Raster, luma: Uint8Array, stock: Paper) {
  const { width: w, height: h, data } = raster
  const { field, folds, frame, color } = stock
  const row = new Float32Array(w * 3)
  const lightness = new Uint8Array(w * h).fill(255)
  const ink = new Uint8Array(w * h)
  const first = Math.max(1, Math.ceil(w * Math.max(frame.left, stock.rim?.left ?? 0))),
    last = Math.min(w - 1, Math.floor(w * Math.min(frame.right, stock.rim?.right ?? 1)))
  // At the top and bottom of a photographed leaf the edge is rarely
  // perfectly level. Exclude the thin, sloping cut from the ink histogram.
  const guard = Math.min(0.016, (frame.bottom - frame.top) * 0.022)
  const start = Math.max(1, Math.ceil(h * Math.max(0.021, frame.top + guard))),
    end = Math.min(h - 1, Math.floor(h * Math.min(0.979, frame.bottom - guard)))
  const white = light(...color)
  for (let y = start; y < end; y++) {
    const fy = (y + 0.5) / h
    paperRow(field, fy, row)
    for (let x = first; x < last; x++) {
      const p = y * w + x
      const dist = Math.min(x, w - 1 - x) / w
      const map = folds[x < w / 2 ? 0 : 1]
      const k = x * 3
      let bg = light(row[k], row[k + 1], row[k + 2])
      if (map && dist < foldWidth) bg = Math.min(bg, interpolateFold(map, dist, fy))
      if (bg < Math.min(34, white * 0.17)) continue
      const v = luma[p] / bg
      lightness[p] = Math.min(255, Math.round(255 * v))
      const i = p * 4
      // Strong cyan, yellow and red ink can be almost as bright as paper.
      const chroma = Math.max(
        Math.abs(data[i] - data[i + 1] - v * (row[k] - row[k + 1])),
        Math.abs(data[i + 1] - data[i + 2] - v * (row[k + 1] - row[k + 2])),
      )
      if (v < 0.46 + 0.29 * clamp((bg / white - 0.4) * 2.5) || (chroma > 45 && bg > white * 0.86)) ink[p] = 1
    }
  }
  return { ink, lightness }
}

function components(ink: Uint8Array, w: number, h: number, stock: Paper) {
  const { frame, folds } = stock
  const white = light(...stock.color)
  const queue = new Uint32Array(w * h)
  const minSize = Math.max(5, Math.round(w * h * 0.000006))
  const neighbours = [-w - 1, -w, -w + 1, -1, 1, w - 1, w, w + 1]
  let count = 0
  for (let i = w; i < ink.length - w; i++) {
    if (ink[i] !== 1) continue
    let head = 0,
      tail = 1,
      x0 = w,
      x1 = 0,
      y0 = h,
      y1 = 0
    queue[0] = i
    ink[i] = 2
    while (head < tail) {
      const p = queue[head++]
      const y = (p / w) | 0,
        x = p - y * w
      x0 = Math.min(x0, x)
      x1 = Math.max(x1, x)
      y0 = Math.min(y0, y)
      y1 = Math.max(y1, y)
      for (let k = 0; k < 8; k++) {
        const q = p + neighbours[k]
        if (ink[q] === 1) {
          queue[tail++] = q
          ink[q] = 2
        }
      }
    }
    const near = Math.min(x0 / w - frame.left, frame.right - x1 / w)
    const edge = near < 0.052
    const scratch =
      edge &&
      (y1 - y0 > 0.59 * h || (near < 0.033 && y1 - y0 > Math.max(h * 0.024, (x1 - x0) * 6))) &&
      x1 - x0 < 0.026 * w
    const rim = frame.top > 0.065 && frame.bottom < 0.935 && near < 0.043 && x1 - x0 < 0.022 * w
    const cx = (x0 + x1 + 1) / (2 * w)
    const fold = folds[cx < 0.5 ? 0 : 1]
    const shadow =
      fold &&
      near < 0.055 &&
      tail < 0.00022 * w * h &&
      interpolateFold(fold, Math.min(cx, 1 - cx), (y0 + y1 + 1) / (2 * h)) <
        white * (near < 0.025 && x1 - x0 < w * 0.01 ? 0.88 : 0.7)
    const speck = shadow || (near < 0.009 && tail < 0.00007 * w * h)
    const sliver = (y1 < h * 0.034 || y0 > h * 0.966) && edge
    if (tail < minSize || scratch || sliver || speck || rim) {
      for (let p = 0; p < tail; p++) ink[queue[p]] = 0
    } else count += tail
  }
  return count
}

function margin(counts: Uint32Array, reverse: boolean, threshold: number) {
  const length = counts.length
  const window = Math.max(3, Math.ceil(length * 0.012))
  const at = (i: number) => (reverse ? length - 1 - i : i)
  let sum = 0
  for (let i = 0; i < length; i++) {
    sum += counts[at(i)]
    if (i >= window) sum -= counts[at(i - window)]
    if (sum >= threshold) {
      let k = Math.max(0, i - window + 1)
      while (k < i && !counts[at(k)]) k++
      return at(k)
    }
  }
  return -1
}

// Ignore a detached folio number or tiny marginal pencil mark for the
// common layout. It remains in the original image and the safety bounds.
function block(counts: Uint32Array, threshold: number, amount: number, vertical: boolean) {
  const start = margin(counts, false, threshold),
    end = margin(counts, true, threshold)
  function trim(from: number, step: number) {
    let sum = 0,
      gap = 0
    for (let d = 0; d < counts.length * (vertical ? 0.12 : 0.17); d++) {
      const i = from + d * step
      if (i < 0 || i >= counts.length) break
      sum += counts[i]
      if (sum > Math.min(counts.length * 0.7, amount * (vertical ? 0.009 : 0.006))) break
      gap = counts[i] ? 0 : gap + 1
      if (gap > counts.length * (vertical ? 0.012 : 0.023)) {
        let j = i + step
        while (j >= 0 && j < counts.length && !counts[j]) j += step
        if (j >= 0 && j < counts.length && Math.abs(j - from) < counts.length * 0.17) return j
        break
      }
    }
    return from
  }
  const first = trim(start, 1),
    last = trim(end, -1)
  return [first / counts.length, (last + 1) / counts.length]
}

function rules(counts: Uint32Array, extent: number, first: number, last: number) {
  // A line is often shared between two pixels. Use the weighted center
  // of the stroke so the page doesn't wobble by a pixel as the skew changes.
  const n = counts.length
  function strongest(from: number, to: number) {
    let peak = 0,
      position = 0
    for (let i = Math.max(2, Math.floor(n * from)); i < Math.min(n - 2, n * to); i++) {
      const value = counts[i - 1] + counts[i] + counts[i + 1]
      if (value > peak) {
        peak = value
        position = (i + 0.5 + (counts[i + 1] - counts[i - 1]) / value) / n
      }
    }
    return peak > extent * 0.56 ? position : null
  }
  const a = strongest(first - 0.004, first + 0.026)
  const b = strongest(last - 0.026, last + 0.004)
  return a !== null && b !== null && b - a > 0.45 ? [a, b] : null
}

function limits(ink: Uint8Array, lightness: Uint8Array, w: number, h: number, angle: number, amount: number) {
  const sin = Math.sin(angle * radians),
    cos = Math.cos(angle * radians)
  const columns = new Uint32Array(w),
    rows = new Uint32Array(h),
    aligned = new Uint32Array(w),
    levels = new Uint32Array(h)
  const midX = (w - 1) / 2,
    midY = (h - 1) / 2
  let above = h,
    below = 0
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      if (!ink[y * w + x]) continue
      const col = Math.round((x - midX) * cos - (y - midY) * sin + midX)
      const row = (x - midX) * sin + (y - midY) * cos + midY
      columns[x]++
      rows[y]++
      if (col >= 0 && col < w) aligned[col]++
      if (row >= 0 && row < h - 1) levels[Math.round(row)]++
      above = Math.min(above, row)
      below = Math.max(below, row)
    }
  // Isolated book stamps and pencil marks in the margin should not move
  // a full block of type. Keep small ornaments attached to a thin rule.
  const threshold = Math.max(10, Math.min(h * 0.052, amount * 0.00055))
  const [a, b] = block(columns, threshold, amount, false)
  const [left, right] = block(aligned, threshold, amount, false)
  const [top, bottom] = block(levels, threshold, amount, true)
  const print = {
    left: a,
    right: b,
    top: margin(rows, false, threshold) / h,
    bottom: (margin(rows, true, threshold) + 1) / h,
  }
  const x = rules(aligned, h, left, right),
    y = rules(levels, w, top, bottom)
  const ruled = !!(x && y)
  const edges = x && y ? { left: x[0], right: x[1], top: y[0], bottom: y[1] } : { left, right, top, bottom }
  const frame = ruled ? measureRules(lightness, w, h, angle * radians, edges) : undefined
  const box = frame?.box ?? edges
  const center = (l: number, r: number) => Number(((1 - l - r) * 50).toFixed(2))
  const clipped = above < 0 || below >= h
  return {
    print,
    box,
    ruled,
    corners: frame?.corners,
    clipped,
    shift: center(box.left, box.right),
    unrotatedShift: center(a, b),
  }
}

// The skew detector deliberately ignores the top and bottom edge. A page
// number can still live there, even on a white strip added by a PDF editor.
// Protect small, isolated strokes without feeding them into text alignment.
function protectMargins(luma: Uint8Array, w: number, h: number, stock: Paper, print: Bounds) {
  const white = light(...stock.color)
  const inset = Math.ceil(w * 0.08)
  const band = Math.ceil(h * 0.034)
  function marks(reverse: boolean) {
    let start = 0,
      ink = 0
    for (let d = 1; d < band; d++) {
      const y = reverse ? h - 1 - d : d
      let dark = 0,
        paper = 0
      for (let i = y * w + inset; i < (y + 1) * w - inset; i++) {
        if (luma[i] < white * 0.67) dark++
        else if (luma[i] > white * 0.86) paper++
      }
      if (!dark || dark > w * 0.18 || paper < w * 0.62) {
        start = ink = 0
        continue
      }
      if (!start) start = d
      ink += dark
      if (d - start >= 2 && ink >= Math.max(5, w * h * 0.000004)) return Math.max(0, start - 2) / h
    }
  }
  if (!stock.frame.top) {
    const top = marks(false)
    if (top !== undefined) {
      print.top = Math.min(print.top, top)
      if (stock.rim) stock.rim.top = Math.min(stock.rim.top, top)
    }
  }
  if (stock.frame.bottom === 1) {
    const bottom = marks(true)
    if (bottom !== undefined) {
      print.bottom = Math.max(print.bottom, 1 - bottom)
      if (stock.rim) stock.rim.bottom = Math.max(stock.rim.bottom, 1 - bottom)
    }
  }
}

export function measure(raster: Raster): Analysis {
  const { width: w, height: h } = raster
  const { luma, color, grain, digital } = sample(raster)
  const untouched: Analysis = {
    angle: 0,
    shift: 0,
    unrotatedShift: 0,
    review: true,
    paper: color,
    stock: null,
    aspect: w / h,
  }
  if (w < 150 || h < 150) return untouched
  // Desk photography has two distinct coordinate systems. A binding and
  // illumination map measured on the desk would damage the actual sheet.
  // Smooth out-of-focus desks can have large areas of flat JPEG color.
  // Only skip the wider search for genuinely flat graphics or white slides.
  const white = light(...color)
  const sheet = findSheet(raster, luma, white, digital && (white > 240 || grain < 0.18))
  if (sheet) {
    const captured: Analysis = { ...untouched, ...sheet, print: sheet.box, review: false }
    const corrected = project(raster, captured, {
      width: w,
      height: h,
      dx: 0,
      dy: 0,
      sx: 1,
      sy: 1,
      angle: sheet.angle * radians,
    })
    const stock = photographedPaper(corrected, sheet.box)
    if (stock)
      return {
        ...captured,
        paper: stock.color,
        stock,
        ink: inkProfile(corrected, stock.color, sheet.box),
      }
  }
  if (digital && w > h) return untouched
  const stock = describe(raster, luma, color, grain)
  // A letter in a white PDF mat can have two different paper colors.
  // When we cannot safely separate them, strong text baselines still let
  // us level the page without trimming, recoloring or shifting its contents.
  function levelOnly() {
    if (light(...color) < 162 || Math.max(...color) - Math.min(...color) > 72) return untouched
    const text = axis(luma, w, h, false, { left: 0.08, right: 0.92, top: 0.08, bottom: 0.92 })
    if (!text || text.confidence < 1.75 || text.distinct < 1.3 || text.gain < 1.04) return untouched
    return { ...untouched, angle: Number(text.angle.toFixed(2)) }
  }
  if (!stock) return levelOnly()
  const { ink, lightness } = findInk(raster, luma, stock)
  const amount = components(ink, w, h, stock)
  const { frame } = stock
  if (amount < w * h * 0.00028)
    return {
      ...untouched,
      stock: frame.top || frame.left || frame.right < 1 || frame.bottom < 1 ? stock : null,
    }
  let angle = angleOf(lightness, w, h, frame)
  let { print, box, ruled, corners, shift, unrotatedShift, clipped } = limits(
    ink,
    lightness,
    w,
    h,
    angle,
    amount,
  )
  if (!corners && !clipped) {
    const detected = plate(lightness, w, h, print, stock)
    if (detected) {
      angle = detected.angle
      box = detected.box
      corners = detected.corners
      ruled = true
      shift = Number(((1 - box.left - box.right) * 50).toFixed(2))
    }
  }
  protectMargins(luma, w, h, stock, print)
  // Thin borders may lie entirely outside the dark-ink mask. Include them
  // in the protected source area before removing any scanner surround.
  if (corners) {
    const sin = Math.sin(angle * radians),
      cos = Math.cos(angle * radians)
    for (const point of corners) {
      const x = 0.5 + (point.x - 0.5) * cos + ((point.y - 0.5) * sin * h) / w
      const y = 0.5 + (point.y - 0.5) * cos - ((point.x - 0.5) * sin * w) / h
      print.left = Math.min(print.left, x)
      print.right = Math.max(print.right, x)
      print.top = Math.min(print.top, y)
      print.bottom = Math.max(print.bottom, y)
    }
  }
  const span = print.right - print.left
  const origin = (1 - frame.left - frame.right) * 50
  if (span > 0.983 && !frame.top && !frame.left && frame.right === 1 && frame.bottom === 1) return levelOnly()
  if (span > 0.983 || span < 0.13 || Math.abs(shift - origin) > 15 || Math.abs(unrotatedShift - origin) > 15)
    return {
      ...untouched,
      stock: frame.top || frame.left || frame.right < 1 || frame.bottom < 1 ? stock : null,
    }
  return {
    angle: clipped ? 0 : angle,
    shift: clipped ? unrotatedShift : shift,
    unrotatedShift,
    review:
      clipped ||
      Math.abs(shift - origin) > 12 ||
      Math.abs(angle) > 3 ||
      print.left < 0.006 ||
      print.right > 0.994,
    paper: stock.color,
    stock,
    ink: inkProfile(raster, stock.color, frame),
    print,
    box,
    ruled,
    corners: clipped ? undefined : corners,
    aspect: w / h,
  }
}
