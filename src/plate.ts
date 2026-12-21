import { foldWidth, interpolateFold, type Bounds, type Paper } from './paper'
import { light } from './tone'
import type { Corners } from './rules'

type Point = { x: number; y: number }
type Line = { m: number; b: number }
const samples = 60

// Lithographs often have a hairline much fainter than the picture itself.
// Vote for a continuous ridge, even if it never crosses the ink threshold.
// Each section gets at most one vote per line so dense hatching can't win
// by contributing more samples than the blank paper alongside it.
function ridge(lines: Point[][], center: number, depth: number): Line | undefined {
  if (lines.filter((row) => row.length).length < samples * 0.62) return
  let best = 0,
    m = 0,
    b = 0
  const votes = new Uint8Array(depth + 1)
  for (let a = -60; a <= 60; a++) {
    const slope = a / 660
    votes.fill(0)
    for (const row of lines) {
      let previous = -1
      for (const p of row) {
        const bin = Math.round(p.y - (p.x - center) * slope)
        if (bin === previous || bin <= 0 || bin >= depth) continue
        votes[bin]++
        previous = bin
      }
    }
    for (let i = 1; i < depth; i++) {
      const score = votes[i] + 0.68 * (votes[i - 1] + votes[i + 1])
      if (score > best) {
        best = score
        m = slope
        b = i - slope * center
      }
    }
  }
  if (best < samples * 0.52) return
  // Subpixel least-squares refinement, discarding isolated crossings.
  for (const tolerance of [2.2, 1.5, 1.25]) {
    let n = 0,
      sx = 0,
      sy = 0,
      xy = 0,
      xx = 0
    for (const row of lines) {
      let distance = tolerance,
        match: Point | undefined
      for (const p of row) {
        const d = Math.abs(p.y - m * p.x - b)
        if (d < distance) {
          distance = d
          match = p
        }
      }
      if (!match) continue
      n++
      sx += match.x
      sy += match.y
      xx += match.x * match.x
      xy += match.x * match.y
    }
    if (n < samples * 0.62) return
    m = (xy - (sx * sy) / n) / (xx - (sx * sx) / n)
    b = (sy - m * sx) / n
  }
  return { m, b }
}

export function plate(lightness: Uint8Array, w: number, h: number, print: Bounds, stock: Paper) {
  const sheet = stock.frame
  const white = light(...stock.color)
  const { left, right, top, bottom } = print
  const pw = (right - left) * w,
    ph = (bottom - top) * h
  if (pw < 0.38 * w || ph < 0.32 * h) return
  function edge(vertical: boolean, target: number, inset: number) {
    const depth = vertical ? w : h
    const stride = vertical ? 1 : w
    const span = vertical ? ph : pw
    const center = vertical ? ((top + bottom) * h) / 2 : ((left + right) * w) / 2
    const origin = target * depth
    const min = Math.max(
      4,
      Math.ceil((vertical ? sheet.left : sheet.top) * depth) + 4,
      Math.floor(origin - inset),
    )
    const max = Math.min(
      depth - 4,
      Math.floor((vertical ? sheet.right : sheet.bottom) * depth) - 4,
      Math.ceil(origin + inset),
    )
    const lines: Point[][] = []
    for (let i = 0; i < samples; i++) {
      const pos = Math.floor(center + ((i + 0.5) / samples - 0.5) * span * 0.79)
      const start = vertical ? pos * w : pos
      const row: Point[] = []
      for (let j = min; j < max; j++) {
        const p = start + j * stride,
          v = lightness[p]
        if (v >= 239 || v > lightness[p - stride] || v >= lightness[p + stride]) continue
        const before = lightness[p - 3 * stride],
          after = lightness[p + 3 * stride]
        const shoulder = Math.min(before, after)
        if (shoulder < 191 || shoulder - v < 16) continue
        if (vertical) {
          // A crease can be straight enough to win a line vote. It has
          // shadow on both sides instead of the paper beside a printed rule.
          const fold = stock.folds[j < w / 2 ? 0 : 1]
          const d = Math.min(j, w - j) / w
          if (fold && d < foldWidth && interpolateFold(fold, d, pos / h) < white * 0.71) continue
        }
        const a = Math.max(0, shoulder - lightness[p - stride])
        const b = Math.max(0, shoulder - lightness[p + stride])
        const y = j + 0.5 + (b - a) / (a + shoulder - v + b)
        row.push({ x: pos + 0.5, y })
      }
      lines.push(row)
    }
    return ridge(lines, center, depth)
  }
  const a = edge(true, left, 0.13 * pw)
  if (!a) return
  const b = edge(true, right, 0.13 * pw)
  if (!b || Math.abs(a.m - b.m) > 0.035) return
  const c = edge(false, top, 0.17 * ph)
  if (!c) return
  const d = edge(false, bottom, 0.17 * ph)
  if (!d || Math.abs(c.m - d.m) > 0.035) return
  const slope = (a.m + b.m - c.m - d.m) / 4
  if (
    Math.abs(slope) > 0.087 ||
    Math.max(Math.abs(a.m - slope), Math.abs(b.m - slope), Math.abs(c.m + slope), Math.abs(d.m + slope)) >
      0.035
  )
    return
  const rad = Math.atan(slope)
  const cos = Math.cos(rad),
    sin = Math.sin(rad)
  function cross(v: Line, u: Line) {
    const x = (u.b * v.m + v.b) / (1 - u.m * v.m),
      y = u.m * x + u.b
    return {
      x: 0.5 + ((x - w / 2) * cos - (y - h / 2) * sin) / w,
      y: 0.5 + ((y - h / 2) * cos + (x - w / 2) * sin) / h,
    }
  }
  const corners: Corners = [cross(a, c), cross(b, c), cross(b, d), cross(a, d)]
  const [tl, tr, br, bl] = corners
  const box = {
    left: (tl.x + bl.x) / 2,
    right: (tr.x + br.x) / 2,
    top: (tl.y + tr.y) / 2,
    bottom: (bl.y + br.y) / 2,
  }
  if ((box.right - box.left) * w < 0.78 * pw || (box.bottom - box.top) * h < 0.71 * ph) return
  return { angle: Number(((rad * 180) / Math.PI).toFixed(2)), corners, box }
}
