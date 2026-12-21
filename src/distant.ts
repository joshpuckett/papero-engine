import type { Raster } from './paper'
import type { Point } from './rules'

type Hue = { r: number; g: number; b: number }

// Brightness alone can miss a white sheet against a pale desk. In a pair
// of rings, compare the median color after subtracting luminance. Use this
// only to weight edge votes. The four sides are verified independently.
function paperDirection({ width: w, height: h, data }: Raster): Hue | undefined {
  const median = (a: number[]) => a.sort((a, b) => a - b)[a.length >> 1]
  function tone(inner: boolean) {
    const reds: number[] = [],
      greens: number[] = [],
      blues: number[] = []
    for (let i = 0; i < 64; i++) {
      const angle = (i * Math.PI) / 32
      const radius = (inner ? 0.065 : 0.365) + 0.035 * Math.sin(i * 2.13)
      const x = Math.floor(w * (0.5 + radius * Math.cos(angle))),
        y = Math.floor(h * (0.5 + radius * Math.sin(angle)))
      const k = 4 * (y * w + x)
      const l = (data[k] + data[k + 1] + data[k + 2]) / 3
      reds.push(data[k] - l)
      greens.push(data[k + 1] - l)
      blues.push(data[k + 2] - l)
    }
    return { r: median(reds), g: median(greens), b: median(blues) }
  }
  const middle = tone(true),
    outer = tone(false)
  const r = middle.r - outer.r,
    g = middle.g - outer.g,
    b = middle.b - outer.b
  const length = Math.hypot(r, g, b)
  if (length > 8) return { r: r / length, g: g / length, b: b / length }
}

type Mark = Point & { weight: number }

// A distant page can occupy just a small patch in a wide photograph.
// Vote for edge positions over the image, keeping multiple candidates
// per scan line. This lets a page win even with a visible desk edge or
// an object crossing some of the scan lines.
function distantEdge(
  image: Raster,
  light: Uint8Array,
  vertical: boolean,
  reverse: boolean,
  from: number,
  to: number,
  hue: Hue | undefined,
  expected?: number,
) {
  const { width: w, height: h, data } = image
  const depth = vertical ? w : h,
    span = vertical ? h : w
  const step = (vertical ? 1 : w) * (reverse ? -1 : 1)
  const radius = Math.max(2, Math.round(Math.max(w, h) / 500))
  const n = 80
  const points: Mark[] = []
  for (let i = 0; i < n; i++) {
    const t = Math.floor(from + ((to - from) * (i + 0.5)) / n)
    const start = (vertical ? t * w : t) + (reverse ? (depth - 1) * Math.abs(step) : 0)
    const samples: Mark[] = []
    for (let d = 4 * radius; d < depth * 0.62; d++) {
      const p = start + d * step,
        a = p - radius * step,
        b = p + radius * step
      if (
        light[b] < 130 ||
        light[a] > light[b] + (hue ? 36 : 16) ||
        Math.abs(light[b + step * 2 * radius] - light[b]) > 18 ||
        Math.abs(light[a - step * 2 * radius] - light[a]) > 20
      )
        continue
      let rise = 0,
        drop = 0,
        max = -255,
        min = 255
      for (let c = 0; c < 3; c++) {
        const edge = data[4 * b + c] - data[4 * a + c],
          far = data[4 * (b + step * radius * 2) + c] - data[4 * (a - step * radius * 2) + c]
        max = Math.max(max, Math.min(edge, far))
        min = Math.min(min, Math.max(edge, far))
        rise += Math.max(0, Math.min(edge, far))
        drop += Math.max(0, -edge)
      }
      const tint = hue
        ? (data[b * 4] - data[a * 4]) * hue.r +
          (data[b * 4 + 1] - data[a * 4 + 1]) * hue.g +
          (data[b * 4 + 2] - data[a * 4 + 2]) * hue.b
        : 0
      if (tint < 5 && (rise < 8 || drop > rise * 1.45)) continue
      const contrast = Math.abs(light[p] - light[p - step])
      const lightness = Math.min(1, Math.max(0.3, (light[b] - 120) / 60))
      const dir = vertical ? w : 1
      if (Math.abs(light[a + dir] - light[a]) + Math.abs(light[a - dir] - light[a]) > 14) continue
      const intensity = Math.min(1, rise / 23)
      const evidence = hue ? 0.84 * Math.min(1, Math.max(0, tint) / 12) + 0.16 * intensity : intensity
      const weight =
        evidence *
        (0.24 + 0.76 * Math.min(1, Math.max(0, max - min) / 13)) *
        (0.72 + 0.28 * Math.min(1, contrast / 12)) *
        lightness
      const last = samples.at(-1)
      if (last && d - last.y < radius * 4) {
        if (weight > last.weight) {
          last.weight = weight
          last.y = d
        }
      } else samples.push({ x: t + 0.5, y: d, weight })
    }
    samples.sort((a, b) => b.weight - a.weight)
    for (const mark of samples.slice(0, 7)) {
      if (reverse) mark.y = depth - mark.y
      points.push(mark)
    }
  }
  if (points.length < n * 0.148) return
  const tol = Math.max(2, Math.max(w, h) * 0.0035)
  const mid = (from + to) / 2,
    reach = span * 0.4
  const hist = new Float32Array(Math.ceil((depth + 2 * reach) / tol) + 4)
  const dm = (tol * 1.3) / (to - from)
  let best = 0,
    m = 0,
    b = 0
  // Bin the intercepts for each slope. Split each vote between adjacent
  // bins so that the result is stable when a boundary moves one pixel.
  for (let slope = -0.65; slope < 0.65; slope += dm) {
    hist.fill(0)
    for (const p of points) {
      const z = (p.y - slope * (p.x - mid) + reach) / tol
      const k = z | 0
      hist[k] += (1 - z + k) * p.weight
      hist[k + 1] += (z - k) * p.weight
    }
    for (let k = 1; k < hist.length - 1; k++) {
      let score = hist[k] + 0.5 * (hist[k - 1] + hist[k + 1])
      if (expected !== undefined)
        score *= Math.max(0.2, 1 - (Math.abs(tol * k - reach - expected) / depth) * 3.75)
      if (!vertical) score *= Math.max(0.65, 1 - Math.abs(slope) * 0.66)
      if (score > best) {
        best = score
        m = slope
        b = tol * k - reach - m * mid
      }
    }
  }
  if (best < n * 0.045) return
  // Refine the strongest line with progressively narrower residuals.
  for (const range of [1.6 * tol, tol, tol * 0.7]) {
    let k = 0,
      xx = 0,
      xy = 0,
      x = 0,
      y = 0
    for (const p of points) {
      if (Math.abs(p.y - m * p.x - b) > range) continue
      k++
      xx += p.x * p.x
      xy += p.x * p.y
      x += p.x
      y += p.y
    }
    if (k < n * (vertical ? 0.135 : 0.24)) return
    const denominator = k * xx - x * x
    if (denominator <= 0) return
    m = (k * xy - x * y) / denominator
    if (Math.abs(m) > 0.7) return
    b = (y - m * x) / k
  }
  const extents = points.filter((p) => Math.abs(p.y - m * p.x - b) < tol)
  if (extents.length < 2 || extents[extents.length - 1].x - extents[0].x < (to - from) * 0.16) return
  return { m, b, start: extents[0].x, end: extents[extents.length - 1].x }
}

export function distantEdges(image: Raster, light: Uint8Array) {
  const { width: w, height: h } = image
  const hue = paperDirection(image)
  const left = distantEdge(image, light, true, false, h * 0.16, h * 0.84, hue)
  if (!left) return
  const right = distantEdge(image, light, true, true, h * 0.16, h * 0.84, hue)
  if (!right || Math.abs(left.m - right.m) > 0.55) return
  const a = left.b + left.m * h * 0.5,
    z = right.b + right.m * h * 0.5
  if (z - a < 0.115 * w || a < 0 || z > w) return
  // Search across the middle of the two sides for the shorter edges.
  const from = a + (z - a) * 0.14,
    to = z - (z - a) * 0.14
  const top = distantEdge(image, light, false, false, from, to, hue, Math.min(left.start, right.start))
  if (!top) return
  const bottom = distantEdge(image, light, false, true, from, to, hue, Math.max(left.end, right.end))
  if (!bottom || Math.abs(top.m - bottom.m) > 0.55) return
  return { left, right, top, bottom }
}

// Reject alignments inside an illustration or a block of text. Along all
// four edges, the same color step must survive outside the immediate border.
export function reliableSurround(image: Raster, light: Uint8Array, pts: Point[]) {
  const { data, width: w, height: h } = image
  const side = (i: number) => Math.hypot(pts[i].x - pts[(i + 1) % 4].x, pts[i].y - pts[(i + 1) % 4].y)
  const unit = Math.min(side(0), side(1), side(2), side(3))
  if (
    side(0) * side(1) > w * h * 0.55 ||
    unit < Math.min(w, h) * 0.195 ||
    side(0) / side(2) > 1.75 ||
    side(2) / side(0) > 1.75 ||
    side(1) / side(3) > 1.75 ||
    side(3) / side(1) > 1.75
  )
    return false
  const colors: number[][] = [[], [], []]
  const deltas: number[][] = []
  let dark = 0,
    total = 0,
    obscured = 0,
    variance = 0
  for (let i = 0; i < 4; i++) {
    const a = pts[i],
      b = pts[(i + 1) % 4]
    const dx = (a.y - b.y) / side(i),
      dy = (b.x - a.x) / side(i)
    const changes: number[][] = [[], [], []]
    let ok = 0
    const r = Math.max(2, unit * 0.017)
    for (let j = 0; j < 36; j++) {
      const f = (j + 1) / 37,
        x = a.x * (1 - f) + b.x * f,
        y = a.y * (1 - f) + b.y * f
      const at = (s: number) => {
        const col = Math.floor(x + dx * s * r),
          row = Math.floor(y + dy * s * r)
        return col >= 0 && col < w && row >= 0 && row < h ? row * w + col : -1
      }
      const inside = at(1),
        outside = at(-1),
        away = at(-2.7)
      if (inside < 0 || outside < 0 || away < 0) continue
      for (let k = 0; k < 3; k++) changes[k].push(data[4 * inside + k] - data[4 * outside + k])
      const inner = light[inside],
        outer = light[outside]
      if (outer < 95) dark++
      if (Math.abs(light[away] - outer) > 30) obscured++
      variance += Math.min(40, Math.abs(light[away] - outer))
      if (inner < 125 || inner + 36 < outer || Math.abs(light[away] - outer) > 24) continue
      let rise = 0,
        drop = 0
      let lo = 255,
        hi = -255
      for (let k = 0; k < 3; k++) {
        const a = data[4 * inside + k] - data[4 * outside + k]
        const z = data[4 * inside + k] - data[4 * away + k]
        lo = Math.min(lo, Math.max(a, z))
        hi = Math.max(hi, Math.min(a, z))
        rise += Math.max(0, Math.min(a, z))
        drop += Math.max(0, -a)
      }
      if ((rise > 9 && drop < 1.36 * rise) || hi - lo > 12) {
        ok++
        for (let k = 0; k < 3; k++) colors[k].push(data[4 * outside + k])
      }
    }
    if (ok < 18) return false
    const rgb = changes.map((a) => a.sort((a, b) => a - b)[a.length >> 1])
    const l = (rgb[0] + rgb[1] + rgb[2]) / 3
    deltas.push(rgb.map((c) => c - l))
    total += ok
  }
  // A table or a column of print can supply a very strong straight line.
  // It should not replace a side of the page unless the color changes in
  // the same direction as it does at the other three edges.
  if (total < 36 * 4 * 0.8 || obscured > 7 || (dark > 7 && dark < 132) || variance > 900) return false
  const med = [0, 1, 2].map((k) => {
    const a = deltas.map((s) => s[k]).sort((a, b) => a - b)
    return (a[1] + a[2]) * 0.5
  })
  const energy = med.reduce((e, m) => e + m * m, 0)
  if (energy > 90 && deltas.some((side) => side.reduce((v, c, i) => v + c * med[i], 0) < 0.2 * energy))
    return false
  for (const channel of colors) {
    channel.sort((a, b) => a - b)
    if (channel[Math.floor(total * 0.82)] - channel[Math.floor(total * 0.18)] > 65) return false
  }
  return true
}
