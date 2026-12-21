import type { Analysis } from './alignment'
import { texture } from './clean'
import type { Corners } from './rules'
import type { Bounds, Raster, Region } from './paper'

export type Geometry = {
  width: number
  height: number
  sx: number
  sy: number
  dx: number
  dy: number
  angle: number
}

// Solve the mapping from a unit rectangle to the measured quadrilateral.
// The four source points already include the inverse of the page rotation.
// This lets us rectify, scale, deskew and center in one sampling pass.
function transform(corners: Corners, w: number, h: number, angle: number) {
  const cos = Math.cos(angle),
    sin = Math.sin(angle)
  const [a, b, c, d] = corners.map(({ x, y }) => {
    const u = (x - 0.5) * w,
      v = (y - 0.5) * h
    return { x: u * cos + v * sin + (w - 1) / 2, y: v * cos - u * sin + (h - 1) / 2 }
  })
  const ex = b.x - c.x,
    ey = b.y - c.y
  const fx = d.x - c.x,
    fy = d.y - c.y
  const gx = a.x - b.x + c.x - d.x,
    gy = a.y - b.y + c.y - d.y
  const det = ex * fy - fx * ey
  const p = (gx * fy - fx * gy) / det,
    q = (ex * gy - gx * ey) / det
  return {
    a: (1 + p) * b.x - a.x,
    b: (1 + q) * d.x - a.x,
    c: a.x,
    d: (1 + p) * b.y - a.y,
    e: (1 + q) * d.y - a.y,
    f: a.y,
    p,
    q,
  }
}

export function project(source: Raster, analysis: Analysis, geometry: Geometry, region?: Region) {
  const { width: w, height: h, data } = source
  const { width, height, dx, dy, sx, sy, angle } = geometry
  const box = analysis.box as Bounds
  const measured = analysis.angle * (Math.PI / 180)
  const matrix = transform(analysis.corners!, region?.pageWidth ?? w, region?.pageHeight ?? h, measured)
  if (region) {
    matrix.a -= region.x * matrix.p
    matrix.b -= region.x * matrix.q
    matrix.c -= region.x
    matrix.d -= region.y * matrix.p
    matrix.e -= region.y * matrix.q
    matrix.f -= region.y
  }
  const du = 1 / ((box.right - box.left) * sx * width)
  const dv = 1 / ((box.bottom - box.top) * sy * height)
  // Rotate user adjustments around the rectified page, keeping the source
  // corners fixed. Otherwise a small manual nudge can expose the desk again.
  const sin = Math.sin(angle - measured),
    cos = Math.cos(angle - measured)
  const first = 0.5 - dx - width / 2
  const top = 0.5 - dy - height / 2
  const stepU = du * cos,
    stepV = -dv * sin
  const stepX = matrix.a * stepU + matrix.b * stepV
  const stepY = matrix.d * stepU + matrix.e * stepV
  const stepS = matrix.p * stepU + matrix.q * stepV
  const image = new ImageData(width, height)
  const out = image.data,
    row = w * 4
  const { paper, stock, capture } = analysis
  for (let y = 0; y < height; y++) {
    const u0 = (first * cos + (top + y) * sin - (box.left - 0.5) * sx * width) * du
    const v0 = ((top + y) * cos - first * sin - (box.top - 0.5) * sy * height) * dv
    let rx = matrix.a * u0 + matrix.b * v0 + matrix.c
    let ry = matrix.d * u0 + matrix.e * v0 + matrix.f
    let s = 1 + matrix.p * u0 + matrix.q * v0
    for (let x = 0; x < width; x++, rx += stepX, ry += stepY, s += stepS) {
      const col = rx / s,
        line = ry / s
      const i = (y * width + x) * 4
      const outside =
        capture && (Math.abs(u0 + x * stepU - 0.5) > 0.4975 || Math.abs(v0 + x * stepV - 0.5) > 0.4975)
      if (outside || col < 0 || col >= w - 1 || line < 0 || line >= h - 1) {
        const noise = stock ? texture(x, y, stock.grain * 0.52) : 0
        for (let k = 0; k < 3; k++) out[i + k] = paper[k] + noise
      } else {
        const ix = col | 0,
          iy = line | 0
        const u = col - ix,
          t = line - iy
        const pos = row * iy + 4 * ix
        for (let k = 0; k < 3; k++) {
          const j = pos + k
          const a = data[j] + u * (data[j + 4] - data[j])
          const b = data[j + row] + u * (data[j + row + 4] - data[j + row])
          out[i + k] = a + t * (b - a)
        }
      }
      out[i + 3] = 255
    }
  }
  return image
}
