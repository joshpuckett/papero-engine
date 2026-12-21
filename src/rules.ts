import type { Bounds } from './paper'

export type Point = { x: number; y: number }
export type Corners = [Point, Point, Point, Point]

function middle(values: number[]) {
  return values.sort((a, b) => a - b)[values.length >> 1]
}

// Fit in deskewed page coordinates. The projection gives a good starting
// location, but a taper can make the peak favor just one end of a rule.
// The median of separated pairs rejects corners, dirt and nearby lettering.
function fit(points: Point[], depth: number) {
  if (points.length < 30) return
  const slopes: number[] = []
  for (let i = 0; i < points.length; i++) {
    for (let j = i + 1; j < points.length; j++) {
      const dx = points[j].x - points[i].x
      if (dx > 0.22) slopes.push((points[j].y - points[i].y) / dx)
    }
  }
  if (!slopes.length) return
  const slope = middle(slopes)
  const origin = middle(points.map(({ x, y }) => y - slope * x))
  let xx = 0,
    xy = 0,
    x = 0,
    y = 0,
    n = 0
  for (const p of points) {
    if (Math.abs(p.y - origin - p.x * slope) * depth > 1.65) continue
    n++
    x += p.x
    y += p.y
    xx += p.x * p.x
    xy += p.x * p.y
  }
  if (n < 30 || n < points.length * 0.72) return
  const m = (xy - (x * y) / n) / (xx - (x * x) / n)
  if (!Number.isFinite(m) || Math.abs(m) > 0.035) return
  return { m, b: (y - m * x) / n }
}

export function measureRules(lightness: Uint8Array, w: number, h: number, angle: number, bounds: Bounds) {
  const sin = Math.sin(angle),
    cos = Math.cos(angle)
  function stroke(vertical: boolean, edge: number, from: number, to: number) {
    const depth = vertical ? w : h
    const span = vertical ? h : w
    const points: Point[] = []
    const band = Math.ceil(depth * 0.018)
    const center = Math.floor(edge * depth)
    for (let i = 0; i < 48; i++) {
      const pos = from + ((to - from) * (i + 2)) / 51
      const t = pos * span - span / 2
      let weight = 0,
        offset = 0,
        width = 0
      let closest = Infinity,
        hit = 0
      for (let j = center - band; j <= center + band; j++) {
        const normal = j + 0.5 - depth / 2
        const x = vertical ? normal : t,
          y = vertical ? t : normal
        const px = Math.floor(x * cos + y * sin + w / 2)
        const py = Math.floor(y * cos - x * sin + h / 2)
        const value = px < 0 || px >= w || py < 0 || py >= h ? 255 : lightness[py * w + px]
        if (value < 197) {
          const k = 230 - value
          // Project the center of the actual sampled pixel, avoiding a
          // second rounding step on lines only one or two pixels thick.
          const u = px + 0.5 - w / 2,
            v = py + 0.5 - h / 2
          offset += k * (vertical ? u * cos - v * sin : u * sin + v * cos)
          weight += k
          width++
        } else if (weight) {
          const mean = 0.5 + offset / (weight * depth)
          const distance = Math.abs(mean - edge)
          if (width <= Math.max(4, depth * 0.006) && weight > 85 && distance < closest) {
            hit = mean
            closest = distance
          }
          weight = width = offset = 0
        }
      }
      if (hit) points.push({ x: pos, y: hit })
    }
    return fit(points, depth)
  }

  const { left, right, top, bottom } = bounds
  const a = stroke(true, left, top, bottom)
  const b = stroke(true, right, top, bottom)
  const c = stroke(false, top, left, right)
  const d = stroke(false, bottom, left, right)
  if (!a || !b || !c || !d) return
  function intersect(vertical: { m: number; b: number }, horizontal: { m: number; b: number }) {
    const x = (vertical.b + vertical.m * horizontal.b) / (1 - vertical.m * horizontal.m)
    return { x, y: horizontal.b + x * horizontal.m }
  }
  const corners: Corners = [intersect(a, c), intersect(b, c), intersect(b, d), intersect(a, d)]
  const [tl, tr, br, bl] = corners
  const box = {
    left: (tl.x + bl.x) / 2,
    right: (tr.x + br.x) / 2,
    top: (tl.y + tr.y) / 2,
    bottom: (bl.y + br.y) / 2,
  }
  const drift = Math.max(
    Math.abs(tl.x - bl.x) * w,
    Math.abs(tr.x - br.x) * w,
    Math.abs(tl.y - tr.y) * h,
    Math.abs(bl.y - br.y) * h,
  )
  return { box, corners: drift > 0.65 ? corners : undefined }
}
