import type { Bounds, Raster } from './paper'
import type { Corners, Point } from './rules'
import { distantEdges, reliableSurround } from './distant'

type Line = { m: number; b: number }

// A sheet on a desk can be lighter or darker than its surroundings. Search
// from each outside edge for a step in RGB with paper on its inner side.
// Long, almost rectangular printed borders fail the exterior-color check.
function edge(image: Raster, light: Uint8Array, white: number, vertical: boolean, reverse: boolean) {
  const { width: w, height: h, data } = image
  const span = vertical ? h : w,
    depth = vertical ? w : h
  const step = (vertical ? 1 : w) * (reverse ? -1 : 1)
  const points: Point[] = []
  const radius = Math.max(1, Math.round(depth * 0.002))
  const n = 64
  for (let i = 0; i < n; i++) {
    const t = Math.floor(span * (0.215 + (0.57 * (i + 0.5)) / n))
    const start = (vertical ? t * w : t) + (reverse ? (depth - 1) * Math.abs(step) : 0)
    const base = start + step * Math.floor(depth * 0.008)
    const desk = light[base]
    let best = 0,
      where = 0
    for (let d = radius * 3; d < depth * 0.405; d++) {
      const p = start + step * d
      const l = p - step * radius,
        r = p + step * radius
      const inside = light[r],
        outside = light[l]
      // A shadow under a raised sheet can be much darker than the desk.
      if (inside < Math.max(125, 0.74 * white) || outside - desk > 48 || desk - outside > 106) continue
      const noise = Math.abs(light[r + step * radius * 2] - inside)
      if (noise > 24 || Math.abs(light[l - step * radius * 2] - outside) > 65) continue
      const a = 4 * l,
        b = 4 * r
      const contrast =
        Math.abs(data[b] - data[a]) +
        Math.abs(data[b + 1] - data[a + 1]) +
        Math.abs(data[b + 2] - data[a + 2])
      if (contrast < 24 || Math.abs(data[b] - data[b + 2]) > 72) continue
      // A real edge remains visible on either side of a wider sample.
      // Requiring the same polarity rejects dark rules and text that
      // would otherwise overwhelm a faint transition on a pale desk.
      const farL = 4 * (p - step * radius * 3)
      const farR = 4 * (p + step * radius * 3)
      let stable = 0
      for (let k = 0; k < 3; k++) {
        const rise = data[b + k] - data[a + k]
        const farRise = data[farR + k] - data[farL + k]
        if (rise * farRise > 0) stable += Math.min(Math.abs(rise), Math.abs(farRise))
      }
      if (stable < 14) continue
      const gradient = Math.abs(light[p] - light[p - step])
      // On a textured desk the strongest gradient may belong to the grain.
      // Favor the first sustained transition to smooth, low-chroma paper.
      const bias = Math.max(data[b], data[b + 1], data[b + 2]) - Math.min(data[b], data[b + 1], data[b + 2])
      const score =
        stable -
        Math.min(bias, 32) * 1.5 -
        noise * 1.5 +
        Math.min(gradient * 1.6, stable * 0.7) -
        Math.abs(outside - desk) * 0.62 -
        (60 * d) / depth
      if (score > best) {
        best = score
        where = d
      }
    }
    if (where) points.push({ x: t + 0.5, y: reverse ? depth - where : where })
  }
  if (points.length < n * 0.37) return
  // A caption or diagonal mark can cross some of the sample lines. Fit
  // the consensus first, then refine only points close to that line.
  const tol = Math.max(1.65, depth * 0.0026)
  let support = 0,
    m = 0,
    b = 0
  for (let i = 0; i < points.length; i += 2) {
    const a = points[i]
    for (let j = i + 10; j < points.length; j += 2) {
      const z = points[j]
      const slope = (z.y - a.y) / (z.x - a.x)
      if (Math.abs(slope) > 0.58) continue
      const intercept = a.y - slope * a.x
      let hits = 0
      for (const p of points) if (Math.abs(p.y - slope * p.x - intercept) < tol) hits++
      if (hits > support) {
        support = hits
        m = slope
        b = intercept
      }
    }
  }
  if (support < n * 0.34) return
  for (const range of [tol, Math.max(1.25, tol * 0.55)]) {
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
    if (k < n * 0.31) return
    m = (k * xy - x * y) / (k * xx - x * x)
    b = (y - m * x) / k
  }
  return { m, b }
}

function intersection(v: Line, h: Line) {
  const x = (v.b + v.m * h.b) / (1 - v.m * h.m)
  return { x, y: h.m * x + h.b }
}

// A tilted rectangle is foreshortened. Recover its proportions from the
// two orthogonal directions of the sheet in camera space. The center of
// the photograph approximates the principal point. Near-parallel edges
// make focal length unreliable, so keep the measured ratio in that case.
function aspect(points: Point[], w: number, h: number, measured: number, distant: boolean) {
  const [a, b, c, d] = points.map(({ x, y }) => ({ x: x - w / 2, y: y - h / 2 }))
  const ex = b.x - c.x,
    ey = b.y - c.y,
    fx = d.x - c.x,
    fy = d.y - c.y
  const gx = a.x - b.x + c.x - d.x,
    gy = a.y - b.y + c.y - d.y
  const det = ex * fy - fx * ey
  const p = (gx * fy - fx * gy) / det,
    q = (ex * gy - gx * ey) / det
  const u = (1 + p) * b.x - a.x,
    v = (1 + p) * b.y - a.y,
    x = (1 + q) * d.x - a.x,
    y = (1 + q) * d.y - a.y
  const area = Math.max(w, h) ** 2
  const f2 = -(u * x + v * y) / (p * q)
  // When perspective is weak the vanishing point is poorly conditioned.
  // A typical phone focal length is a better prior for a distant sheet.
  const guess = (distant ? 0.86 : 1) * area
  if (distant) {
    const cosine =
      (u * x + v * y + guess * p * q) /
      Math.sqrt((u * u + v * v + guess * p * p) * (x * x + y * y + guess * q * q))
    if (Math.abs(cosine) > 0.085) return
  } else if (!(f2 > 0.3 * area && f2 < 4 * area)) return measured
  const trust = distant
    ? f2 > 0.4 * area && f2 < 2.25 * area
      ? Math.min(0.7, Math.abs(p * q) * 45)
      : 0
    : Math.min(0.85, Math.abs(p * q) * 100)
  const focal = trust ? guess + (f2 - guess) * trust : guess
  const ratio = Math.sqrt((u * u + v * v + focal * p * p) / (x * x + y * y + focal * q * q))
  return Math.abs(ratio / measured - 1) < (distant ? 0.48 : 0.095) ? ratio : measured
}

export type Sheet = {
  corners: Corners
  box: Bounds
  angle: number
  capture: { aspect: number; scale: number; frame: Bounds }
}

function closeEdges(image: Raster, light: Uint8Array, white: number) {
  if (white < 150) return
  const left = edge(image, light, white, true, false)
  if (!left) return
  const right = edge(image, light, white, true, true)
  if (!right || Math.abs(left.m - right.m) > 0.46) return
  const top = edge(image, light, white, false, false)
  if (!top) return
  const bottom = edge(image, light, white, false, true)
  if (!bottom || Math.abs(top.m - bottom.m) > 0.46) return
  if (Math.abs(left.m + right.m + top.m + bottom.m) > 0.55) return
  return { left, right, top, bottom }
}

function detect(image: Raster, light: Uint8Array, white: number, distant: boolean): Sheet | undefined {
  const { width: w, height: h } = image
  const edges = distant ? distantEdges(image, light) : closeEdges(image, light, white)
  if (!edges) return
  const { left, right, top, bottom } = edges
  const pts = [
    intersection(left, top),
    intersection(right, top),
    intersection(right, bottom),
    intersection(left, bottom),
  ]
  if (
    pts.some(
      (p) =>
        !Number.isFinite(p.x + p.y) || p.x < 0.01 * w || p.y < 0.01 * h || p.x > 0.99 * w || p.y > 0.99 * h,
    )
  )
    return
  const length = (i: number) => Math.hypot(pts[i].x - pts[(i + 1) % 4].x, pts[i].y - pts[(i + 1) % 4].y)
  const width = (length(0) + length(2)) * 0.5,
    height = (length(1) + length(3)) * 0.5
  if (pts[0].x >= pts[1].x || pts[0].y >= pts[3].y || pts[3].x >= pts[2].x || pts[1].y >= pts[2].y) return
  if (distant) {
    if (
      width < w * 0.12 ||
      height < h * 0.14 ||
      width * height < w * h * 0.036 ||
      width / height < 0.32 ||
      width / height > 3
    )
      return
    if (!reliableSurround(image, light, pts)) return
  } else {
    if (width < w * 0.385 || height < h * 0.39 || width * height < w * h * 0.19) return
    if (!consistentDesk(image, light, white, pts)) return
  }
  const angle = Number(
    (
      ((Math.atan(left.m) + Math.atan(right.m) - Math.atan(top.m) - Math.atan(bottom.m)) * 45) /
      Math.PI
    ).toFixed(2),
  )
  const rad = (angle * Math.PI) / 180,
    cos = Math.cos(rad),
    sin = Math.sin(rad)
  const corners = pts.map(({ x, y }) => ({
    x: 0.5 + ((x - w / 2) * cos - (y - h / 2) * sin) / w,
    y: 0.5 + ((y - h / 2) * cos + (x - w / 2) * sin) / h,
  })) as Corners
  // Fit the recovered rectangle into the original page without stretching.
  const projected = aspect(pts, w, h, width / height, distant)
  if (!projected || !Number.isFinite(projected)) return
  const ratio = projected / (w / h)
  const dx = 0.5 * Math.min(1, ratio),
    dy = 0.5 * Math.min(1, 1 / ratio)
  // Keep the longest, most detailed edge as the native resolution. The
  // rest of the photo is desk, not extra pixels to spend on a larger JPEG.
  const scale = Math.min(1, Math.max(length(0), length(1), length(2), length(3)) / Math.max(w, h))
  const columns = pts.map((p) => p.x / w)
  const rows = pts.map((p) => p.y / h)
  const frame = {
    left: Math.min(...columns),
    right: Math.max(...columns),
    top: Math.min(...rows),
    bottom: Math.max(...rows),
  }
  return {
    angle,
    corners,
    capture: { aspect: projected, scale, frame },
    box: { left: 0.5 - dx, right: 0.5 + dx, top: 0.5 - dy, bottom: 0.5 + dy },
  }
}

function consistentDesk(image: Raster, light: Uint8Array, white: number, pts: Point[]) {
  const { width: w, height: h } = image
  // Recheck the transitions near the corners too. This rejects desk grain,
  // photographs surrounded by a white mat, and lines printed on white paper.
  const tones: number[] = [],
    tints: number[] = []
  for (let i = 0; i < 4; i++) {
    const tone: number[] = [],
      tint: number[] = []
    const a = pts[i],
      b = pts[(i + 1) % 4]
    let ok = 0,
      paper = 0
    for (let j = 0; j < 50; j++) {
      const t = 0.045 + (0.91 * j) / 49
      const x = a.x + t * (b.x - a.x),
        y = a.y + t * (b.y - a.y)
      const at = (s: number) => Math.floor(y + s * (h / 2 - y)) * w + Math.floor(x + s * (w / 2 - x))
      const inner = at(0.018),
        outer = at(-0.016)
      const margin = Math.min(x / w, y / h, 1 - x / w, 1 - y / h)
      const beyond = at(-Math.min(0.07, 1.8 * margin))
      tone.push(light[beyond])
      tint.push(image.data[beyond * 4] - image.data[beyond * 4 + 2])
      if (light[inner] < white * 0.73) continue
      let difference = 0
      for (let c = 0; c < 3; c++)
        difference += Math.abs(image.data[4 * inner + c] - image.data[4 * outer + c])
      if (difference >= 23) ok++
      if (light[outer] > white * 0.9 && Math.abs(image.data[outer * 4] - image.data[outer * 4 + 2]) < 24)
        paper++
    }
    if (ok < 24 || paper > 36) return
    tones.push(tone.sort((a, b) => a - b)[25])
    tints.push(tint.sort((a, b) => a - b)[25])
  }
  // A book resting in a cradle can expose its dark cover, the opposite
  // leaf and a strip of the scanner lid. Favor the inner printed rules
  // over piecing four unrelated sides into one quadrilateral.
  const range = Math.max(...tones) - Math.min(...tones)
  const cast = Math.max(...tints) - Math.min(...tints)
  if (range > 84 || cast > 48 || (range > 55 && cast > 26)) return
  return true
}

export function findSheet(
  image: Raster,
  light: Uint8Array,
  white: number,
  digital = false,
): Sheet | undefined {
  if (Math.min(image.width, image.height) < 340) return
  const sheet = detect(image, light, white, false)
  if (sheet || digital) return sheet
  return detect(image, light, white, true)
}
