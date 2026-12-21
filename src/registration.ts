import type { Analysis } from './alignment'
import type { Adjustments } from './restoration'

export type Size = { width: number; height: number }
export type Registration = {
  width: number
  height: number
  offset: number
  size?: Size
  photo?: boolean
}

// Camera framing is meaningful only on the rectified plane. Disabling
// perspective should show the complete, unwarped input photo again.
export function activeLayout(options: Adjustments, layout?: Registration) {
  return options.match && (!layout?.photo || options.straighten) ? layout : undefined
}

function median(values: number[]) {
  values.sort((a, b) => a - b)
  const i = values.length >> 1
  return values.length % 2 ? values[i] : (values[i - 1] + values[i]) / 2
}

function dimensions(a: Analysis) {
  const { stock, box, print, aspect } = a
  if (a.capture || !stock || !box || !print) return
  const frame = stock.frame
  // A photographed leaf often occupies only part of the scanner bed.
  // Use the same magnification in both axes and leave room for the folio.
  const fit = Math.min(2.3, 1 / Math.max(frame.right - frame.left, frame.bottom - frame.top))
  const width = box.right - box.left
  const height = box.bottom - box.top
  if (width < 0.12 || height < 0.12) return
  return { width, height, fit, aspect, ruled: a.ruled, box, print }
}

// Build one target for each recurring layout. A page number, a small
// vignette and a full text block must never all be scaled to the same size.
// Use the book's own proportions, without any sample- or title-specific data.
export function register(pages: Record<number, Analysis>, sizes: Size[] = []) {
  const metrics = Object.values(pages)
    .map(dimensions)
    .filter((v) => v !== undefined)
  const formats = sizes.filter(Boolean)
  const photos = Object.values(pages).flatMap((p) => (p.capture ? [p.capture.aspect] : []))
  const result: Record<number, Registration> = {}
  for (const [key, a] of Object.entries(pages)) {
    const index = Number(key)
    const size = sizes[index]
    if (a.capture && a.box) {
      // A portrait page in a landscape photo should fill a portrait PDF.
      // Stabilize the estimated proportions across a series of like sheets.
      const peers = photos.filter((r) => Math.abs(Math.log(r / a.capture!.aspect)) < 0.042)
      const ratio = median(peers)
      const edge = size ? Math.max(size.width, size.height) : 792
      result[index] = {
        photo: true,
        width: 1 / (a.box.right - a.box.left),
        height: 1 / (a.box.bottom - a.box.top),
        offset: 0,
        size: { width: edge * Math.min(1, ratio), height: edge * Math.min(1, 1 / ratio) },
      }
      continue
    }
    const m = dimensions(a)
    if (!m) continue
    const { width, height, aspect, box, print, fit } = m
    const peers = metrics.filter(
      (other) =>
        Math.abs(other.aspect / aspect - 1) < 0.075 &&
        other.ruled === m.ruled &&
        Math.abs((other.width * other.fit) / (width * fit) - 1) < 0.092 &&
        Math.abs((other.height * other.fit) / (height * fit) - 1) < 0.115,
    )
    // Group near-identical media boxes while leaving inserts, landscape
    // plates and genuine changes of paper format independent.
    const similar = size
      ? formats.filter(
          (s) =>
            Math.abs(s.width / size.width - 1) < 0.055 &&
            Math.abs(s.height / size.height - 1) < 0.055 &&
            Math.abs(s.width / s.height / aspect - 1) < 0.05,
        )
      : []
    const format =
      similar.length > 1
        ? {
            width: median(similar.map((s) => s.width)),
            height: median(similar.map((s) => s.height)),
          }
        : size
    const targetAspect = format ? format.width / format.height : aspect
    const ratio = targetAspect / aspect
    let sx = fit / Math.max(1, ratio),
      sy = sx * ratio
    const repeated = peers.length >= 2 && width < 0.95 && aspect < 1.14
    if (repeated) {
      const target = median(peers.map((p) => p.width * p.fit))
      sx = target / width
      sy = sx * ratio
      // Opposite rules provide actual horizontal and vertical references
      // for small scanner stretch. Free artwork always scales uniformly.
      if (m.ruled) {
        const exact = median(peers.map((p) => p.height * p.fit)) / height
        if (Math.abs(exact / sy - 1) < 0.032) sy = exact
      }
    }
    const sameLayout = repeated && (height * fit > 0.48 || peers.length >= 3)
    const from = sameLayout ? (box.top + box.bottom) / 2 : (a.stock!.frame.top + a.stock!.frame.bottom) / 2
    const dy = Math.max(-0.12, Math.min(0.12, 0.5 - from))
    const safety = Math.max(
      1,
      (sx * (Math.max(box.right, print.right) - Math.min(box.left, print.left))) / 0.978,
      (sy * (Math.max(box.bottom, print.bottom) - Math.min(box.top, print.top))) / 0.978,
    )
    sx /= safety
    sy /= safety
    const offset = Math.min(
      0.49 / sy - Math.max(print.bottom, box.bottom) + 0.5,
      Math.max(dy, -0.49 / sy - Math.min(print.top, box.top) + 0.5),
    )
    result[index] = { width: sx, height: sy, offset, size: format }
  }
  return result
}
