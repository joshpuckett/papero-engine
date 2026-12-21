import type { Bounds, Raster } from './paper'

// A cropped scan can contain almost as much scanner bed as book. Start
// through the middle of the leaf, where even a badly offset book is visible.
// An upper percentile ignores lines of type. The median tint distinguishes
// warm paper from a gray backing of almost exactly the same brightness.
function profile(raster: Raster, luma: Uint8Array, vertical: boolean, from: number, to: number) {
  const { width, height, data } = raster
  const length = vertical ? height : width
  const gray = new Uint8Array(length)
  const tint = new Int16Array(length)
  const light = new Uint8Array(48)
  const warm = new Int16Array(48)
  const samples = new Uint32Array(48)
  for (let j = 0; j < samples.length; j++) {
    const at = from + ((to - from) * (j + 0.5)) / samples.length
    samples[j] = vertical ? Math.floor(at * width) : Math.floor(at * height) * width
  }
  for (let i = 0; i < length; i++) {
    const start = vertical ? i * width : i
    for (let j = 0; j < samples.length; j++) {
      const k = start + samples[j]
      light[j] = luma[k]
      warm[j] = data[4 * k] - data[4 * k + 2]
    }
    gray[i] = light.sort()[36]
    tint[i] = warm.sort()[24]
  }
  return { gray, tint }
}

type Profile = ReturnType<typeof profile>

// Find the outer cover and then the first continuous stretch of paper
// beyond it. A single dark hairline in a print cannot be a cover.
function cover({ gray, tint }: Profile, reverse: boolean, white: number) {
  const n = gray.length
  const at = (i: number) => (reverse ? n - 1 - i : i)
  const run = Math.max(3, Math.round(n * 0.006))
  const black = gray[at(run * 3)] < white * 0.48
  const minCover = Math.max(3, Math.round(run * 0.6))
  let trough = 0,
    paperBy = -1,
    darkest = 255,
    clear = 0
  for (let i = 0; i < n * 0.485; i++) {
    if (gray[at(i)] < white * 0.54) {
      if (!trough) darkest = 255
      darkest = Math.min(darkest, gray[at(i)])
      // A near-black binding can have a much wider stack of page edges.
      if (++trough >= minCover) paperBy = i + run * (darkest < white * 0.4 ? 18 : 8)
      clear = 0
    } else {
      trough = 0
      // A cover should give way to paper nearby. Do not pair a dark
      // patch of artwork with a distant highlight inside the same plate.
      if (i > paperBy) continue
      if (gray[at(i)] > white * 0.875) clear++
      else clear = 0
      if (clear >= run) {
        if (i < n * 0.135) return
        const change = tint[at(i + 3 * run)] - tint[at(3 * run)]
        if (black || Math.abs(change) > 15) return i / n
        return
      }
    }
  }
}

// Inward-facing shadows can contain a strip of the facing page. Only use
// this search for scans that have separate confirmation of a scanner bed.
function seam({ gray }: Profile, reverse: boolean, white: number) {
  const n = gray.length
  const v = (d: number) => gray[reverse ? n - 1 - d : d]
  const radius = Math.max(2, Math.round(n * 0.002))
  let darkest = white * 0.89,
    fold = 0
  for (let d = radius; d < n * 0.12; d++) {
    const low = (v(d - radius) + v(d) * 2 + v(d + radius)) / 4
    if (low < darkest && v(d + radius * 7) > low + 8) {
      darkest = low
      fold = d
    }
  }
  if (!fold) return 0
  let end = fold + radius
  while (end < fold + 0.035 * n && v(end) < white * 0.87) end++
  return (end + radius) / n
}

function endOfBed({ gray, tint }: Profile, reverse: boolean, white: number, warmth: number) {
  const n = gray.length
  const at = (d: number) => (reverse ? n - 1 - d : d)
  const gap = Math.max(3, Math.round(n * 0.009))
  let cut = 0,
    best = 0
  for (let d = gap; d < n * 0.38; d++) {
    const past = at(d - gap),
      next = at(d + gap)
    if (gray[next] < white * 0.78 || gray[at(d + gap * 2)] < white * 0.77) continue
    const color = tint[next] - tint[past]
    const bright = gray[next] - gray[past]
    // Prefer the transition onto the same stock as the long side margin.
    // This rejects the outer edge of a scanner lid above the actual page.
    const score = Math.min(55, bright) + Math.min(65, color * 2) - Math.abs(tint[next] - warmth) * 2
    if (score > best && (bright > 36 || color > 15)) {
      best = score
      cut = d + gap
    }
  }
  return cut / n
}

export function surround(raster: Raster, luma: Uint8Array, white: number, fallback: Bounds): Bounds {
  const framed = fallback.top > 0 && fallback.bottom < 1
  const across = profile(raster, luma, false, 0.36, 0.675)
  if (!framed) {
    const l = cover(across, false, white),
      r = cover(across, true, white)
    if (l || r) {
      const left = l || seam(across, false, white)
      const right = 1 - (r || seam(across, true, white))
      const w = right - left
      if (w > 0.38) {
        const down = profile(raster, luma, true, left + 0.18 * w, right - 0.18 * w)
        const warm = across.tint[Math.round(raster.width * (l ? left + 0.035 : right - 0.035))]
        const top = endOfBed(down, false, white, warm)
        const bottom = 1 - endOfBed(down, true, white, warm)
        if (top > 0 && bottom < 1 && bottom - top > 0.39) return { left, top, right, bottom }
      }
    }
  } else {
    // On a tightly cropped leaf the binding may be the only side visible.
    const left = fallback.left < 0.05 ? Math.max(fallback.left, seam(across, false, white)) : fallback.left
    const right =
      fallback.right > 0.95 ? Math.min(fallback.right, 1 - seam(across, true, white)) : fallback.right
    return { ...fallback, left, right }
  }
  return fallback
}
