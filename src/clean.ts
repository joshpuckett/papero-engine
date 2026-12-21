import type { Analysis } from './alignment'
import { foldWidth, interpolateFold, paperRow, type Raster, type Region } from './paper'
import { clamp, light } from './tone'
import type { Geometry } from './projection'

// The paper field is measured on a flat sheet fitted into the source
// aspect ratio. When the output is cropped to the sheet itself, sample
// the same part of that field in both the preview and the exported PDF.
export function cleanPhoto(image: Raster, analysis: Analysis, geometry: Geometry, strength: number) {
  const { width, height, sx, sy } = geometry
  const region = {
    x: (width * (sx - 1)) / 2,
    y: (height * (sy - 1)) / 2,
    pageWidth: width * sx,
    pageHeight: height * sy,
  }
  cleanScan(image, analysis, region, strength)
}

function smooth(x: number) {
  const t = clamp(x)
  return t * t * (3 - 2 * t)
}

// Deterministic, monochromatic grain for newly exposed paper. Its amplitude
// is measured on the blank parts of this page, and is zero on flat stock.
export function texture(x: number, y: number, grain: number) {
  let n = Math.imul(x + 317, 0x71a17b) ^ Math.imul(y + 173, 0x4f35b1d)
  n = Math.imul(n ^ (n >>> 16), 0x45d9f3b)
  return (((n & 255) + ((n >>> 8) & 255) - 255) / 128) * grain
}

// Work in the scan's original orientation. In particular, do not rotate
// the fold into the ink before recovering local contrast.
export function cleanScan(image: Raster, analysis: Analysis, region?: Region, strength = 1) {
  const { width, height, data } = image
  const w = region?.pageWidth ?? width,
    h = region?.pageHeight ?? height
  const x0 = region?.x ?? 0,
    y0 = region?.y ?? 0
  const { stock, print, box, capture } = analysis
  if (!stock) return
  const { color, folds, field, frame, rim } = stock
  const safeLeft = Math.max(frame.left, rim?.left ?? 0)
  const safeRight = Math.min(frame.right, rim?.right ?? 1)
  const safeTop = Math.max(frame.top, rim?.top ?? 0)
  const safeBottom = Math.min(frame.bottom, rim?.bottom ?? 1)
  const grain = stock.grain * 0.52
  const slope = Math.sin((analysis.angle * Math.PI) / 180)
  const cos = Math.cos((analysis.angle * Math.PI) / 180)
  const [red, green, blue] = color
  const white = light(red, green, blue)
  const row = new Float32Array(3 * width)
  const left = print?.left ?? 0,
    right = print?.right ?? 1
  const top = print?.top ?? 0,
    bottom = print?.bottom ?? 1
  const framed = frame.top > 0 || frame.bottom < 1 || frame.left > 0 || frame.right < 1
  for (let y = 0; y < height; y++) {
    const fy = (y + y0 + 0.5) / h
    const rotatedLeft = 0.5 - 0.5 * cos - (((fy - 0.5) * h) / w) * slope
    if (fy >= frame.top && fy <= frame.bottom) paperRow(field, fy, row, x0, w)
    const vertical = Math.min(fy - safeTop, safeBottom - fy)
    const clearTop = Math.min(0.031, top - frame.top - 0.012)
    const clearBottom = Math.min(0.025, frame.bottom - bottom - 0.012)
    const offPage = Math.max(
      smooth((clearTop - fy + frame.top) / 0.012),
      smooth((clearBottom - frame.bottom + fy) / 0.012),
    )
    for (let x = 0; x < width; x++) {
      const fx = (x + x0 + 0.5) / w,
        p = (y * width + x) * 4
      const edge = Math.min(fx - safeLeft, safeRight - fx)
      const distance = Math.min(edge, vertical)
      const noise =
        distance < 0.07 || (folds[0] && fx < foldWidth) || (folds[1] && fx > 1 - foldWidth)
          ? texture(x + x0, y + y0, grain)
          : 0
      if (distance < 0 || offPage >= 1) {
        data[p] += strength * (red + noise - data[p])
        data[p + 1] += strength * (green + noise - data[p + 1])
        data[p + 2] += strength * (blue + noise - data[p + 2])
        continue
      }
      const i = x * 3,
        r = data[p],
        g = data[p + 1],
        b = data[p + 2]
      const lr = row[i],
        lg = row[i + 1],
        lb = row[i + 2]
      const v = light(r, g, b),
        local = light(lr, lg, lb)
      const rel = v / Math.max(local, 1)
      const saturation = Math.max(Math.abs(r - g - rel * (lr - lg)), Math.abs(g - b - rel * (lg - lb)))
      const paperLike = clamp((52 - saturation) / 37) * clamp((rel - 0.48) / 0.4)
      const outside = Math.max(left - fx, fx - right)
      // Photographed sheets are projected into a centered rectangle. Blend
      // the visible paper edge into the added margin, wherever it lands.
      const marginDistance =
        capture && box
          ? Math.min(distance, fx - box.left, box.right - fx, fy - box.top, box.bottom - fy)
          : distance
      const feather = 1 - smooth(marginDistance / (framed ? 0.064 : 0.053))
      const margin =
        outside > 0.011 && edge < 0.095
          ? smooth((outside - 0.011) / 0.03) * (1 - smooth((edge - 0.047) / 0.048))
          : 0
      let blank = Math.max(offPage, feather * paperLike, margin * paperLike)
      if (framed) blank = Math.max(blank, margin, feather * smooth((outside - 0.003) / 0.009))
      const adjust = (framed || capture ? 0.88 + 0.12 * feather : 0.72 + 0.28 * feather) * paperLike
      let rr = r + (red - lr) * adjust,
        gg = g + (green - lg) * adjust,
        bb = b + (blue - lb) * adjust

      const side = fx < 0.5 ? 0 : 1
      const fold = folds[side],
        d = Math.min(fx, 1 - fx)
      if (fold && d < foldWidth) {
        const bg = interpolateFold(fold, d, fy)
        const shade = clamp((white - bg - 1) / (white * 0.18))
        const weight = smooth((foldWidth - d) / 0.07) * shade
        const normalized = clamp(v / Math.max(1, bg - Math.min(17, bg * 0.22) * shade))
        const value = 1 - (1 - normalized) * smooth((bg - 26) / 21)
        // Deep folds have a colored scanner cast. In brighter areas
        // retain the chroma of real pigments right up to the binding.
        const pigment = smooth((saturation - 48) / 46) * smooth((bg / white - 0.52) / 0.31)
        const mix = weight * (1 - pigment)
        rr += (red * value - rr) * mix
        gg += (green * value - gg) * mix
        bb += (blue * value - bb) * mix
        const aligned = rotatedLeft + fx * cos
        const clear = box ? Math.max(box.left - aligned, aligned - box.right) : outside
        const buffer = analysis.ruled ? 0.028 : 0.013
        const beyond = smooth((clear - buffer) / 0.012)
        const inShadow = 1 - smooth((d - 0.11) / 0.095)
        const fading = clamp((normalized - 0.52) / 0.28) * (1 - pigment)
        blank = Math.max(
          blank,
          inShadow * beyond,
          smooth((30 - bg) / 14),
          inShadow * fading * clamp((white - bg + 4) / 20),
        )
        // Preserve black ink inside the shadow. Bright sloping paper seams
        // have very little local density, even when the raw pixels are dark.
        if (weight > 0.9 && normalized > 0.54)
          blank = Math.max(blank, smooth((normalized - 0.54) / 0.32) * (1 - pigment))
        if (bg < white * 0.5 && normalized > 0.52) blank = Math.max(blank, smooth((normalized - 0.52) / 0.33))
      }
      data[p] = r + strength * (rr - r + (red + noise - rr) * blank)
      data[p + 1] = g + strength * (gg - g + (green + noise - gg) * blank)
      data[p + 2] = b + strength * (bb - b + (blue + noise - bb) * blank)
    }
  }
}
