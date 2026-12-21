var Papero = (() => {
  var __defProp = Object.defineProperty;
  var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
  var __getOwnPropNames = Object.getOwnPropertyNames;
  var __hasOwnProp = Object.prototype.hasOwnProperty;
  var __export = (target, all) => {
    for (var name in all)
      __defProp(target, name, { get: all[name], enumerable: true });
  };
  var __copyProps = (to, from, except, desc) => {
    if (from && typeof from === "object" || typeof from === "function") {
      for (let key of __getOwnPropNames(from))
        if (!__hasOwnProp.call(to, key) && key !== except)
          __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
    }
    return to;
  };
  var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

  // src/index.ts
  var index_exports = {};
  __export(index_exports, {
    analyzePage: () => analyzePage,
    defaults: () => defaults,
    measure: () => measure,
    register: () => register,
    restore: () => restore,
    restorePage: () => restorePage
  });

  // src/surround.ts
  function profile(raster, luma, vertical, from, to) {
    const { width, height, data } = raster;
    const length = vertical ? height : width;
    const gray = new Uint8Array(length);
    const tint = new Int16Array(length);
    const light2 = new Uint8Array(48);
    const warm = new Int16Array(48);
    const samples2 = new Uint32Array(48);
    for (let j = 0; j < samples2.length; j++) {
      const at = from + (to - from) * (j + 0.5) / samples2.length;
      samples2[j] = vertical ? Math.floor(at * width) : Math.floor(at * height) * width;
    }
    for (let i = 0; i < length; i++) {
      const start = vertical ? i * width : i;
      for (let j = 0; j < samples2.length; j++) {
        const k = start + samples2[j];
        light2[j] = luma[k];
        warm[j] = data[4 * k] - data[4 * k + 2];
      }
      gray[i] = light2.sort()[36];
      tint[i] = warm.sort()[24];
    }
    return { gray, tint };
  }
  function cover({ gray, tint }, reverse, white) {
    const n = gray.length;
    const at = (i) => reverse ? n - 1 - i : i;
    const run = Math.max(3, Math.round(n * 6e-3));
    const black = gray[at(run * 3)] < white * 0.48;
    const minCover = Math.max(3, Math.round(run * 0.6));
    let trough = 0, paperBy = -1, darkest = 255, clear = 0;
    for (let i = 0; i < n * 0.485; i++) {
      if (gray[at(i)] < white * 0.54) {
        if (!trough) darkest = 255;
        darkest = Math.min(darkest, gray[at(i)]);
        if (++trough >= minCover) paperBy = i + run * (darkest < white * 0.4 ? 18 : 8);
        clear = 0;
      } else {
        trough = 0;
        if (i > paperBy) continue;
        if (gray[at(i)] > white * 0.875) clear++;
        else clear = 0;
        if (clear >= run) {
          if (i < n * 0.135) return;
          const change = tint[at(i + 3 * run)] - tint[at(3 * run)];
          if (black || Math.abs(change) > 15) return i / n;
          return;
        }
      }
    }
  }
  function seam({ gray }, reverse, white) {
    const n = gray.length;
    const v = (d) => gray[reverse ? n - 1 - d : d];
    const radius = Math.max(2, Math.round(n * 2e-3));
    let darkest = white * 0.89, fold = 0;
    for (let d = radius; d < n * 0.12; d++) {
      const low = (v(d - radius) + v(d) * 2 + v(d + radius)) / 4;
      if (low < darkest && v(d + radius * 7) > low + 8) {
        darkest = low;
        fold = d;
      }
    }
    if (!fold) return 0;
    let end = fold + radius;
    while (end < fold + 0.035 * n && v(end) < white * 0.87) end++;
    return (end + radius) / n;
  }
  function endOfBed({ gray, tint }, reverse, white, warmth) {
    const n = gray.length;
    const at = (d) => reverse ? n - 1 - d : d;
    const gap = Math.max(3, Math.round(n * 9e-3));
    let cut = 0, best = 0;
    for (let d = gap; d < n * 0.38; d++) {
      const past = at(d - gap), next = at(d + gap);
      if (gray[next] < white * 0.78 || gray[at(d + gap * 2)] < white * 0.77) continue;
      const color = tint[next] - tint[past];
      const bright = gray[next] - gray[past];
      const score = Math.min(55, bright) + Math.min(65, color * 2) - Math.abs(tint[next] - warmth) * 2;
      if (score > best && (bright > 36 || color > 15)) {
        best = score;
        cut = d + gap;
      }
    }
    return cut / n;
  }
  function surround(raster, luma, white, fallback) {
    const framed = fallback.top > 0 && fallback.bottom < 1;
    const across2 = profile(raster, luma, false, 0.36, 0.675);
    if (!framed) {
      const l = cover(across2, false, white), r = cover(across2, true, white);
      if (l || r) {
        const left = l || seam(across2, false, white);
        const right = 1 - (r || seam(across2, true, white));
        const w = right - left;
        if (w > 0.38) {
          const down2 = profile(raster, luma, true, left + 0.18 * w, right - 0.18 * w);
          const warm = across2.tint[Math.round(raster.width * (l ? left + 0.035 : right - 0.035))];
          const top = endOfBed(down2, false, white, warm);
          const bottom = 1 - endOfBed(down2, true, white, warm);
          if (top > 0 && bottom < 1 && bottom - top > 0.39) return { left, top, right, bottom };
        }
      }
    } else {
      const left = fallback.left < 0.05 ? Math.max(fallback.left, seam(across2, false, white)) : fallback.left;
      const right = fallback.right > 0.95 ? Math.min(fallback.right, 1 - seam(across2, true, white)) : fallback.right;
      return { ...fallback, left, right };
    }
    return fallback;
  }

  // src/tone.ts
  var clamp = (x) => Math.max(0, Math.min(1, x));
  var light = (r, g, b) => (r * 3 + g * 6 + b) / 10;
  function inkProfile({ data, width: w, height: h }, paper, frame) {
    const [red, green, blue] = paper;
    const white = Math.max(1, light(...paper));
    const dark = new Uint32Array(256);
    let samples2 = 0, ink = 0, ghost = 0, color = 0;
    const padX = (frame.right - frame.left) * 0.16;
    const padY = (frame.bottom - frame.top) * 0.2;
    for (let y = Math.ceil((frame.top + padY) * h); y < (frame.bottom - padY) * h; y += 3)
      for (let x = Math.ceil((frame.left + padX) * w); x < (frame.right - padX) * w; x += 3) {
        const p = (y * w + x) * 4;
        const r = data[p], g = data[p + 1], b = data[p + 2];
        const v = light(r, g, b), rel = v / white;
        if (rel < 0.81) {
          dark[Math.round(v)]++;
          ink++;
        }
        const cool = (red - blue) * rel - (r - b);
        if (rel > 0.73 && rel < 0.965 && cool > 10 && b > blue - 10) ghost++;
        if (Math.abs(r - g - (red - green) * rel) > 34 || Math.abs(g - b - (green - blue) * rel) > 34) color++;
        samples2++;
      }
    let black = 0, rank = ink * 0.085;
    while (black < 255 && (rank -= dark[black]) > 0) black++;
    const pigment = clamp((color / samples2 - 3e-3) / 0.025);
    const bleed = clamp((ghost / samples2 - 4e-3) / 0.021) * clamp((red - blue - 10) / 16) * clamp((ink / samples2 - 7e-3) / 0.032) * clamp((0.51 - black / white) / 0.22) * (1 - pigment);
    return { black: Math.min(white * 0.57, black), bleed, pigment };
  }
  function finishScan({ width: w, height: h, data }, paper, ink, options) {
    const [red, green, blue] = paper;
    const white = Math.max(1, light(...paper));
    const strength = clamp(options.contrast / 100);
    const sharpness = ink ? clamp(options.sharpen / 100) : 0;
    const bleed = options.showThrough && ink ? ink.bleed : 0;
    const brightest = Math.max(red, green, blue);
    const cast = ink ? brightest - Math.min(red, green, blue) : Math.min(red, green) - blue;
    const neutral = clamp(options.deyellow / 100) * clamp(cast / 5);
    if (!strength && !neutral && !bleed && !sharpness) return;
    const floor = (ink?.black ?? 0) * 0.79;
    const gain = new Float32Array(256), lift = new Float32Array(256);
    const balance = new Float32Array(256);
    for (let v = 0; v < 256; v++) {
      const x = clamp((v - floor) / Math.max(1, white - floor));
      const s = clamp((x - 0.085) / 0.86);
      const t = s * s * (3 - 2 * s);
      const target = white * (0.16 * x + 0.84 * t);
      const delta = strength * (target - Math.min(v, white));
      gain[v] = 1 + Math.min(0, delta) / Math.max(1, v);
      lift[v] = Math.max(0, delta) + strength * t * (255 - brightest) * 0.92;
      const rel = clamp(v / white);
      balance[v] = neutral * rel * clamp((rel - 0.07) / 0.38);
    }
    const addR = brightest - red, addG = brightest - green, addB = brightest - blue;
    const radius = Math.max(1, Math.round(Math.max(w, h) / 1550));
    const luma = sharpness && Math.max(w, h) > 500 ? new Uint8Array(w * h) : null;
    if (luma)
      for (let i = 0; i < luma.length; i++)
        luma[i] = Math.round(light(data[i * 4], data[i * 4 + 1], data[i * 4 + 2]));
    const dy = radius * w;
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const p = y * w + x, i = 4 * p;
        let r = data[i], g = data[i + 1], b = data[i + 2];
        let v = luma ? luma[p] : Math.round(light(r, g, b));
        const rel = v / white;
        const diff = Math.max(Math.abs(r - g - (red - green) * rel), Math.abs(g - b - (green - blue) * rel));
        if (bleed && rel > 0.69 && rel < 1) {
          const cool = (red - blue) * rel - (r - b);
          const mix = bleed * clamp((cool - 4) / 10) * clamp((b - blue + 16) / 11) * clamp((rel - 0.69) / 0.12) * clamp((1 - rel) * 27) * clamp((46 - diff) / 16);
          if (mix > 0) {
            r += (red - r) * mix;
            g += (green - g) * mix;
            b += (blue - b) * mix;
            v = Math.round(light(r, g, b));
          }
        }
        const chroma = clamp((diff - 14) / 36);
        const neutralize = balance[v] * (1 - chroma);
        const k = gain[v] + (1 - gain[v]) * chroma * 0.74;
        let offset = lift[v] * (1 - 0.86 * chroma);
        if (luma && rel < 0.985 && x >= radius && x < w - radius && y >= radius && y < h - radius) {
          const nearby = 2 * (luma[p - radius] + luma[p + radius] + luma[p - dy] + luma[p + dy]) + luma[p - dy - radius] + luma[p - dy + radius] + luma[p + dy - radius] + luma[p + dy + radius];
          const detail = (12 * luma[p] - nearby) / 16;
          const edge2 = clamp((Math.abs(detail) - 3.5) / 9) * clamp((1 - rel) * 6);
          offset += Math.max(-52, Math.min(27, detail)) * edge2 * sharpness * 1.42 * (1 - 0.7 * chroma);
        }
        data[i] = (r + neutralize * addR) * k + offset;
        data[i + 1] = (g + neutralize * addG) * k + offset;
        data[i + 2] = (b + neutralize * addB) * k + offset;
      }
  }

  // src/paper.ts
  function rim(luma, w, h) {
    function side(vertical, reverse) {
      const depth = vertical ? w : h, span = vertical ? h : w;
      const lines = 72;
      const tones = new Uint8Array(lines);
      let dark = false, bright = false;
      for (let d = 0; d < depth * 0.055; d++) {
        const pos = reverse ? depth - 1 - d : d;
        for (let i = 0; i < lines; i++) {
          const t = Math.floor(span * (0.06 + 0.88 * (i + 0.5) / lines));
          tones[i] = luma[vertical ? t * w + pos : pos * w + t];
        }
        tones.sort();
        if (d === 0) {
          dark = tones[66] < 58;
          bright = tones[4] === 255;
          if (!dark && !bright) return 0;
        }
        if (dark && tones[2] < 135 || bright && tones[4] >= 254) continue;
        if (d === 0 || bright && (d < 2 || tones[46] > 250)) return 0;
        return (d + (dark ? 1.4 : 0.8)) / depth;
      }
      return 0;
    }
    const left = side(true, false), right = 1 - side(true, true), top = side(false, false), bottom = 1 - side(false, true);
    if (left || right < 1 || top || bottom < 1) return { left, right, top, bottom };
  }
  function quantile(hist, rank) {
    let i = 0;
    while (i < 255 && (rank -= hist[i]) > 0) i++;
    return i;
  }
  function sample({ width: w, height: h, data }, bounds) {
    const luma = new Uint8Array(w * h);
    const hist = new Uint32Array(256);
    const dx = bounds ? bounds.right - bounds.left : 1;
    const dy = bounds ? bounds.bottom - bounds.top : 1;
    const left = w * ((bounds?.left ?? 0) + dx * 0.1);
    const right = w * ((bounds?.right ?? 1) - dx * 0.1);
    const top = h * ((bounds?.top ?? 0) + dy * 0.15);
    const bottom = h * ((bounds?.bottom ?? 1) - dy * 0.15);
    let count = 0;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const p = y * w + x, i = p * 4;
        const value = Math.round(light(data[i], data[i + 1], data[i + 2]));
        luma[p] = value;
        if (x > left && x < right && y > top && y < bottom) {
          hist[value]++;
          count++;
        }
      }
    }
    const peak = quantile(hist, count * 0.78);
    const color = [0, 0, 0];
    let n = 0, variation = 0, white = 0, solid = 0;
    for (let y = Math.ceil(top); y < bottom; y += 2) {
      for (let x = Math.ceil(left); x < right; x += 2) {
        const p = y * w + x;
        if (luma[p] === luma[p - 1] && luma[p] === luma[p - w] && luma[p] === luma[p + w] && luma[p] === luma[p + 1])
          solid++;
        if (Math.abs(luma[p] - peak) > 5) continue;
        const i = p * 4;
        for (let c = 0; c < 3; c++) color[c] += data[i + c];
        if (data[i] === 255 && data[i + 1] === 255 && data[i + 2] === 255) white++;
        variation += Math.min(6, Math.abs(luma[p] - luma[p - 1]));
        n++;
      }
    }
    for (let c = 0; c < 3; c++) color[c] = n ? Math.round(color[c] / n) : peak;
    const grain = Math.min(3.4, variation / Math.max(1, n) * 1.25);
    const digital = solid > count * 0.132 || white > n * 0.84 && white > count * 0.055 || grain < 0.16 && n > count * 0.025;
    return { luma, color, grain, digital };
  }
  function leaf(luma, w, h, white) {
    const probe = (horizontal, reverse) => {
      const depth = horizontal ? h : w;
      const span = horizontal ? w : h;
      const samples2 = new Uint8Array(80);
      let start = 0, surface2 = 0, border = 0, lastShadow = 0, gap = 0, transition = 0, previous = 0;
      const spanStart = Math.ceil(depth * 3e-3);
      const run = Math.max(3, Math.round(depth * 5e-3));
      for (let d = 0; d < depth * 0.26; d++) {
        const p = reverse ? depth - 1 - d : d;
        for (let i = 0; i < samples2.length; i++) {
          const q = Math.floor(span * (0.21 + 0.58 * i / samples2.length));
          samples2[i] = luma[horizontal ? p * w + q : q * w + p];
        }
        samples2.sort();
        const dark = samples2[8], mid = samples2[40], bright = samples2[71];
        if (d >= spanStart && d < spanStart + run && mid < white * 0.88 && (bright < 0.45 * white || bright - dark < 22))
          border++;
        if (d < depth * 0.072 && bright < white * 0.885) lastShadow = d + 1;
        if (previous && mid - previous > white * 0.058 && bright - dark < 60 && mid > white * 0.77 && d < depth * 0.1)
          transition = d;
        previous = mid;
        if (dark > white * 0.855 && mid > white * 0.896 && bright > white * 0.9) {
          if (!surface2) start = d;
          surface2++;
        } else surface2 = 0;
        if (surface2 >= run && (!gap || start <= lastShadow + 2 * run)) {
          gap = start + Math.round(run * 0.55);
          if (d > depth * 0.072) break;
        }
        if (gap && d > depth * 0.075) break;
      }
      if (transition && (!gap || gap > depth * 0.18 && gap - transition > depth * 0.046))
        gap = transition + Math.round(run * 0.55);
      if (!gap && lastShadow > depth * 0.012 && lastShadow < depth * 0.06 && border >= run * 0.72)
        gap = lastShadow;
      return { matte: border >= run * 0.72 && gap > depth * 8e-3, inset: gap / depth };
    };
    const top = probe(true, false), bottom = probe(true, true);
    const left = probe(false, false), right = probe(false, true);
    const framed = top.matte && bottom.matte || left.matte && right.matte;
    const cut = (edge2) => framed && (edge2.matte || edge2.inset < 0.093) ? edge2.inset : 0;
    return { left: cut(left), top: cut(top), right: 1 - cut(right), bottom: 1 - cut(bottom) };
  }
  function hasPaper(raster, frame, color) {
    const { width: w, height: h, data } = raster;
    let matches = 0, total = 0, filled = 0;
    for (let y = 0; y < 40; y++) {
      for (let x = 0; x < 40; x++) {
        const row = Math.floor((frame.top + (frame.bottom - frame.top) * (y + 0.5) / 40) * h);
        const col = Math.floor((frame.left + (frame.right - frame.left) * (x + 0.5) / 40) * w);
        const p = 4 * (row * w + col);
        const dist = Math.abs(data[p] - color[0]) + Math.abs(data[p + 1] - color[1]) + Math.abs(data[p + 2] - color[2]);
        if (dist < 54) filled++;
        if ((y < 2 || y > 37) && x >= 6 && x <= 33) {
          if (dist < 90) matches++;
          total++;
        }
      }
    }
    return matches >= 0.59 * total && filled > 0.28 * 1600;
  }
  var across = 36;
  var down = 48;
  function illumination({ width: w, height: h, data }, luma, color, frame) {
    const field = new Float32Array(across * down * 3);
    const weights = new Float32Array(across * down);
    const hist = new Uint32Array(256);
    const white = light(...color);
    for (let y = 0; y < down; y++) {
      const start = Math.max(Math.round((y - 0.6) * h / (down - 1)), Math.ceil(frame.top * h));
      const end = Math.min(Math.round((y + 0.6) * h / (down - 1)), Math.floor(frame.bottom * h));
      for (let x = 0; x < across; x++) {
        const left = Math.max(Math.round((x - 0.6) * w / (across - 1)), Math.ceil(frame.left * w));
        const right = Math.min(Math.round((x + 0.6) * w / (across - 1)), Math.floor(frame.right * w));
        if (end <= start || right <= left) continue;
        const k = y * across + x;
        hist.fill(0);
        let total = 0;
        for (let row = start; row < end; row += 2) {
          for (let col = left; col < right; col += 2) {
            hist[luma[row * w + col]]++;
            total++;
          }
        }
        const ref = quantile(hist, total * 0.77);
        if (ref < white * 0.78 || ref > white + 23) continue;
        let n = 0, r = 0, g = 0, b = 0;
        for (let row = start; row < end; row += 2) {
          for (let col = left; col < right; col += 2) {
            const p = row * w + col;
            if (Math.abs(luma[p] - ref) > 6) continue;
            const i = 4 * p;
            r += data[i];
            g += data[i + 1];
            b += data[i + 2];
            n++;
          }
        }
        if (n < Math.max(3, total * 0.17)) continue;
        r /= n;
        g /= n;
        b /= n;
        const tint = Math.abs(r - g - (color[0] - color[1]) * ref / white) + Math.abs(g - b - (color[1] - color[2]) * ref / white);
        if (tint > 22) continue;
        weights[k] = clamp(n / (0.52 * total));
        field[k * 3] = r;
        field[k * 3 + 1] = g;
        field[k * 3 + 2] = b;
      }
    }
    const out = new Uint8Array(field.length);
    for (let y = 0; y < down; y++)
      for (let x = 0; x < across; x++) {
        let r = 0, g = 0, b = 0, sum = 0;
        for (let j = Math.max(0, y - 4); j <= Math.min(down - 1, y + 4); j++) {
          for (let i = Math.max(0, x - 4); i <= Math.min(across - 1, x + 4); i++) {
            const k = j * across + i;
            const d = (x - i) ** 2 + (y - j) ** 2;
            const t = weights[k] / ((1 + d) * (1 + d));
            r += t * field[k * 3];
            g += t * field[k * 3 + 1];
            b += t * field[k * 3 + 2];
            sum += t;
          }
        }
        const at = 3 * (y * across + x);
        const base = 0.04;
        out[at] = Math.round((r + base * color[0]) / (sum + base));
        out[at + 1] = Math.round((g + base * color[1]) / (sum + base));
        out[at + 2] = Math.round((b + base * color[2]) / (sum + base));
      }
    return out;
  }
  var columns = 192;
  var rows = 72;
  var foldWidth = 0.22;
  function binding(luma, w, h, white, right, inset = 0) {
    const at = (d) => right ? w - d - 1 : d;
    const pitch = w * foldWidth / (columns - 1);
    const curves = new Uint8Array(columns * rows);
    const valleys = new Int16Array(rows).fill(-1);
    let shaded = 0, valleysFound = 0;
    for (let j = 0; j < rows; j++) {
      const y = Math.round(j * h / (rows - 1));
      const from = Math.max(1, y - Math.ceil(h * 0.018)), to = Math.min(h - 1, y + Math.ceil(h * 0.018));
      const line = curves.subarray(j * columns, (j + 1) * columns);
      for (let d = 0; d < columns; d++) {
        const x = at(Math.round(d * pitch));
        let peak = 0;
        for (let p = from * w + x; p < to * w; p += w) {
          peak = Math.max(peak, luma[p - w] + 2 * luma[p] + luma[p + w]);
        }
        line[d] = Math.round(peak / 4);
      }
      const first = Math.floor(inset * (columns - 1) / foldWidth);
      const dim = line[first + 2] < white * 0.88 && line[first + 6] < white * 0.9;
      if (dim) shaded++;
      let valley = -1, low = white * 0.865;
      for (let i = first; i < columns * 0.58; i++) {
        const v = (line[Math.max(0, i - 3)] + line[Math.max(0, i - 1)] + line[i] + line[i + 1] + line[i + 3]) / 5;
        if (v < low && line[i + 6] < white * 0.94 && (i < first + 5 || line[i - 5] < white * 0.945)) {
          low = v;
          valley = i;
        }
        if (valley >= 0 && (v > low + white * 0.16 || v > white * 0.89)) break;
      }
      if (valley >= 0 && (dim || low < white * 0.84) && line[valley + 60] > low + white * 0.105) {
        valleys[j] = valley;
        valleysFound++;
      }
    }
    if (shaded < rows * 0.48 && valleysFound < rows * 0.45) return null;
    const map = new Uint8Array(columns * rows);
    const reliable = valleysFound >= rows * 0.42;
    const good = Array.from(valleys).filter((d) => d >= 0).sort((a, b) => a - b);
    const center = good[Math.floor(good.length / 2)] ?? 0;
    for (let j = 0; j < rows; j++) {
      const curve = curves.subarray(j * columns, (j + 1) * columns);
      const nearby = Array.from(valleys.subarray(Math.max(0, j - 4), j + 5)).filter((d) => d >= 0).sort((a, b) => a - b);
      let median2 = nearby[Math.floor(nearby.length / 2)] ?? center;
      if (nearby.length === 0) {
        for (let gap = 5; gap < rows; gap++) {
          const adjacent = valleys[j - gap] >= 0 ? valleys[j - gap] : valleys[j + gap];
          if (adjacent >= 0) {
            median2 = adjacent;
            break;
          }
        }
      }
      const observed = valleys[j];
      let trough = reliable ? Math.abs(observed - median2) < 6 && observed >= 0 ? observed : median2 : Math.floor(inset * (columns - 1) / foldWidth);
      if (trough > 0 && curve[trough] < white * 0.32) trough = Math.max(0, trough - 2);
      let bg = 0;
      for (let d = trough; d < columns; d++) {
        bg = Math.max(bg - 0.3, curve[d]);
        map[j * columns + d] = Math.round(bg);
      }
    }
    const stable = map.slice();
    const neighbors = new Uint8Array(7);
    for (let j = 3; j < rows - 3; j++)
      for (let d = 0; d < columns; d++) {
        const k = j * columns + d;
        for (let i = 0; i < 7; i++) neighbors[i] = map[k + (i - 3) * columns];
        neighbors.sort();
        const median2 = neighbors[3];
        if (map[k] < median2 - 9 || map[k] > median2 + 13 && median2 < white * 0.46) stable[k] = median2;
      }
    return stable;
  }
  function photographedPaper(raster, bounds) {
    const { luma, color, grain } = sample(raster, bounds);
    if (light(...color) < 122 || Math.max(...color) - Math.min(...color) > 94) return null;
    return {
      color,
      grain,
      frame: { left: 0, right: 1, top: 0, bottom: 1 },
      folds: [null, null],
      field: illumination(raster, luma, color, bounds)
    };
  }
  function describe(raster, luma, color, grain) {
    const white = light(...color);
    const { width: w, height: h } = raster;
    if (white < 112 || Math.min(...color) < 65 || Math.max(...color) - Math.min(...color) > 105) return null;
    const initial = leaf(luma, w, h, white);
    let frame = surround(raster, luma, white, initial);
    const originalColor = color;
    if (frame.right - frame.left < 0.78 || frame.bottom - frame.top < 0.7) {
      const x0 = Math.ceil(w * frame.left), x1 = Math.floor(w * frame.right);
      const y0 = Math.ceil(h * frame.top), y1 = Math.floor(h * frame.bottom);
      const hist = new Uint32Array(256);
      let count = 0;
      for (let y = y0; y < y1; y += 3) {
        for (let x = x0; x < x1; x += 3) {
          hist[luma[y * w + x]]++;
          count++;
        }
      }
      const peak = quantile(hist, count * 0.84);
      const rgb = [0, 0, 0];
      let n = 0;
      for (let y = y0; y < y1; y += 3) {
        for (let x = x0; x < x1; x += 3) {
          const k = y * w + x;
          if (Math.abs(luma[k] - peak) > 4) continue;
          for (let c = 0; c < 3; c++) rgb[c] += raster.data[4 * k + c];
          n++;
        }
      }
      if (n) color = [Math.round(rgb[0] / n), Math.round(rgb[1] / n), Math.round(rgb[2] / n)];
    }
    for (const y of [Math.floor(h * 8e-3), Math.floor(h * 0.992)]) {
      let brightColor = 0;
      for (let j = 0; j < 40; j++) {
        const p = (y * w + Math.floor((j + 0.5) * w / 40)) * 4;
        const [r, g, b] = [raster.data[p], raster.data[p + 1], raster.data[p + 2]];
        if (Math.max(r, g, b) - Math.min(r, g, b) > 105) brightColor++;
      }
      if (brightColor > 24) return null;
    }
    if (!hasPaper(raster, frame, color)) {
      if (frame === initial || !hasPaper(raster, initial, originalColor)) return null;
      frame = initial;
      color = originalColor;
    }
    const field = illumination(raster, luma, color, frame);
    const trim = rim(luma, w, h);
    const folds = [
      frame.left ? null : binding(luma, w, h, white, false, trim?.left),
      frame.right < 1 ? null : binding(luma, w, h, white, true, 1 - (trim?.right ?? 1))
    ];
    return { color, grain, frame, field, folds, rim: trim };
  }
  function interpolateFold(map, x, y) {
    const xx = x / foldWidth * (columns - 1);
    const yy = y * (rows - 1);
    const col = Math.min(columns - 2, xx | 0), row = Math.min(rows - 2, yy | 0);
    const p = row * columns + col;
    const a = map[p] + (map[p + 1] - map[p]) * (xx - col);
    const b = map[p + columns] + (map[p + columns + 1] - map[p + columns]) * (xx - col);
    return a + (b - a) * (yy - row);
  }
  function paperRow(field, y, buffer, start = 0, width = buffer.length / 3) {
    const yy = y * (down - 1);
    const j = Math.min(yy | 0, down - 2);
    const v = yy - j;
    const step = (across - 1) / width;
    let xx = step * (start + 0.5);
    for (let p = 0; p < buffer.length; ) {
      const col = Math.min(across - 2, xx | 0);
      const k = (j * across + col) * 3, l = k + across * 3;
      const r = field[k] + v * (field[l] - field[k]);
      const g = field[k + 1] + v * (field[l + 1] - field[k + 1]);
      const b = field[k + 2] + v * (field[l + 2] - field[k + 2]);
      const dr = field[k + 3] + v * (field[l + 3] - field[k + 3]) - r;
      const dg = field[k + 4] + v * (field[l + 4] - field[k + 4]) - g;
      const db = field[k + 5] + v * (field[l + 5] - field[k + 5]) - b;
      do {
        buffer[p++] = r + (xx - col) * dr;
        buffer[p++] = g + (xx - col) * dg;
        buffer[p++] = b + (xx - col) * db;
        xx += step;
      } while (p < buffer.length && xx < col + 1);
    }
  }

  // src/plate.ts
  var samples = 60;
  function ridge(lines, center, depth) {
    if (lines.filter((row) => row.length).length < samples * 0.62) return;
    let best = 0, m = 0, b = 0;
    const votes = new Uint8Array(depth + 1);
    for (let a = -60; a <= 60; a++) {
      const slope = a / 660;
      votes.fill(0);
      for (const row of lines) {
        let previous = -1;
        for (const p of row) {
          const bin = Math.round(p.y - (p.x - center) * slope);
          if (bin === previous || bin <= 0 || bin >= depth) continue;
          votes[bin]++;
          previous = bin;
        }
      }
      for (let i = 1; i < depth; i++) {
        const score = votes[i] + 0.68 * (votes[i - 1] + votes[i + 1]);
        if (score > best) {
          best = score;
          m = slope;
          b = i - slope * center;
        }
      }
    }
    if (best < samples * 0.52) return;
    for (const tolerance of [2.2, 1.5, 1.25]) {
      let n = 0, sx = 0, sy = 0, xy = 0, xx = 0;
      for (const row of lines) {
        let distance = tolerance, match;
        for (const p of row) {
          const d = Math.abs(p.y - m * p.x - b);
          if (d < distance) {
            distance = d;
            match = p;
          }
        }
        if (!match) continue;
        n++;
        sx += match.x;
        sy += match.y;
        xx += match.x * match.x;
        xy += match.x * match.y;
      }
      if (n < samples * 0.62) return;
      m = (xy - sx * sy / n) / (xx - sx * sx / n);
      b = (sy - m * sx) / n;
    }
    return { m, b };
  }
  function plate(lightness, w, h, print, stock) {
    const sheet = stock.frame;
    const white = light(...stock.color);
    const { left, right, top, bottom } = print;
    const pw = (right - left) * w, ph = (bottom - top) * h;
    if (pw < 0.38 * w || ph < 0.32 * h) return;
    function edge2(vertical, target, inset) {
      const depth = vertical ? w : h;
      const stride = vertical ? 1 : w;
      const span = vertical ? ph : pw;
      const center = vertical ? (top + bottom) * h / 2 : (left + right) * w / 2;
      const origin = target * depth;
      const min = Math.max(
        4,
        Math.ceil((vertical ? sheet.left : sheet.top) * depth) + 4,
        Math.floor(origin - inset)
      );
      const max = Math.min(
        depth - 4,
        Math.floor((vertical ? sheet.right : sheet.bottom) * depth) - 4,
        Math.ceil(origin + inset)
      );
      const lines = [];
      for (let i = 0; i < samples; i++) {
        const pos = Math.floor(center + ((i + 0.5) / samples - 0.5) * span * 0.79);
        const start = vertical ? pos * w : pos;
        const row = [];
        for (let j = min; j < max; j++) {
          const p = start + j * stride, v = lightness[p];
          if (v >= 239 || v > lightness[p - stride] || v >= lightness[p + stride]) continue;
          const before = lightness[p - 3 * stride], after = lightness[p + 3 * stride];
          const shoulder = Math.min(before, after);
          if (shoulder < 191 || shoulder - v < 16) continue;
          if (vertical) {
            const fold = stock.folds[j < w / 2 ? 0 : 1];
            const d2 = Math.min(j, w - j) / w;
            if (fold && d2 < foldWidth && interpolateFold(fold, d2, pos / h) < white * 0.71) continue;
          }
          const a2 = Math.max(0, shoulder - lightness[p - stride]);
          const b2 = Math.max(0, shoulder - lightness[p + stride]);
          const y = j + 0.5 + (b2 - a2) / (a2 + shoulder - v + b2);
          row.push({ x: pos + 0.5, y });
        }
        lines.push(row);
      }
      return ridge(lines, center, depth);
    }
    const a = edge2(true, left, 0.13 * pw);
    if (!a) return;
    const b = edge2(true, right, 0.13 * pw);
    if (!b || Math.abs(a.m - b.m) > 0.035) return;
    const c = edge2(false, top, 0.17 * ph);
    if (!c) return;
    const d = edge2(false, bottom, 0.17 * ph);
    if (!d || Math.abs(c.m - d.m) > 0.035) return;
    const slope = (a.m + b.m - c.m - d.m) / 4;
    if (Math.abs(slope) > 0.087 || Math.max(Math.abs(a.m - slope), Math.abs(b.m - slope), Math.abs(c.m + slope), Math.abs(d.m + slope)) > 0.035)
      return;
    const rad = Math.atan(slope);
    const cos = Math.cos(rad), sin = Math.sin(rad);
    function cross(v, u) {
      const x = (u.b * v.m + v.b) / (1 - u.m * v.m), y = u.m * x + u.b;
      return {
        x: 0.5 + ((x - w / 2) * cos - (y - h / 2) * sin) / w,
        y: 0.5 + ((y - h / 2) * cos + (x - w / 2) * sin) / h
      };
    }
    const corners = [cross(a, c), cross(b, c), cross(b, d), cross(a, d)];
    const [tl, tr, br, bl] = corners;
    const box = {
      left: (tl.x + bl.x) / 2,
      right: (tr.x + br.x) / 2,
      top: (tl.y + tr.y) / 2,
      bottom: (bl.y + br.y) / 2
    };
    if ((box.right - box.left) * w < 0.78 * pw || (box.bottom - box.top) * h < 0.71 * ph) return;
    return { angle: Number((rad * 180 / Math.PI).toFixed(2)), corners, box };
  }

  // src/distant.ts
  function paperDirection({ width: w, height: h, data }) {
    const median2 = (a) => a.sort((a2, b2) => a2 - b2)[a.length >> 1];
    function tone(inner) {
      const reds = [], greens = [], blues = [];
      for (let i = 0; i < 64; i++) {
        const angle = i * Math.PI / 32;
        const radius = (inner ? 0.065 : 0.365) + 0.035 * Math.sin(i * 2.13);
        const x = Math.floor(w * (0.5 + radius * Math.cos(angle))), y = Math.floor(h * (0.5 + radius * Math.sin(angle)));
        const k = 4 * (y * w + x);
        const l = (data[k] + data[k + 1] + data[k + 2]) / 3;
        reds.push(data[k] - l);
        greens.push(data[k + 1] - l);
        blues.push(data[k + 2] - l);
      }
      return { r: median2(reds), g: median2(greens), b: median2(blues) };
    }
    const middle2 = tone(true), outer = tone(false);
    const r = middle2.r - outer.r, g = middle2.g - outer.g, b = middle2.b - outer.b;
    const length = Math.hypot(r, g, b);
    if (length > 8) return { r: r / length, g: g / length, b: b / length };
  }
  function distantEdge(image, light2, vertical, reverse, from, to, hue, expected) {
    const { width: w, height: h, data } = image;
    const depth = vertical ? w : h, span = vertical ? h : w;
    const step = (vertical ? 1 : w) * (reverse ? -1 : 1);
    const radius = Math.max(2, Math.round(Math.max(w, h) / 500));
    const n = 80;
    const points = [];
    for (let i = 0; i < n; i++) {
      const t = Math.floor(from + (to - from) * (i + 0.5) / n);
      const start = (vertical ? t * w : t) + (reverse ? (depth - 1) * Math.abs(step) : 0);
      const samples2 = [];
      for (let d = 4 * radius; d < depth * 0.62; d++) {
        const p = start + d * step, a = p - radius * step, b2 = p + radius * step;
        if (light2[b2] < 130 || light2[a] > light2[b2] + (hue ? 36 : 16) || Math.abs(light2[b2 + step * 2 * radius] - light2[b2]) > 18 || Math.abs(light2[a - step * 2 * radius] - light2[a]) > 20)
          continue;
        let rise = 0, drop = 0, max = -255, min = 255;
        for (let c = 0; c < 3; c++) {
          const edge2 = data[4 * b2 + c] - data[4 * a + c], far = data[4 * (b2 + step * radius * 2) + c] - data[4 * (a - step * radius * 2) + c];
          max = Math.max(max, Math.min(edge2, far));
          min = Math.min(min, Math.max(edge2, far));
          rise += Math.max(0, Math.min(edge2, far));
          drop += Math.max(0, -edge2);
        }
        const tint = hue ? (data[b2 * 4] - data[a * 4]) * hue.r + (data[b2 * 4 + 1] - data[a * 4 + 1]) * hue.g + (data[b2 * 4 + 2] - data[a * 4 + 2]) * hue.b : 0;
        if (tint < 5 && (rise < 8 || drop > rise * 1.45)) continue;
        const contrast = Math.abs(light2[p] - light2[p - step]);
        const lightness = Math.min(1, Math.max(0.3, (light2[b2] - 120) / 60));
        const dir = vertical ? w : 1;
        if (Math.abs(light2[a + dir] - light2[a]) + Math.abs(light2[a - dir] - light2[a]) > 14) continue;
        const intensity = Math.min(1, rise / 23);
        const evidence = hue ? 0.84 * Math.min(1, Math.max(0, tint) / 12) + 0.16 * intensity : intensity;
        const weight = evidence * (0.24 + 0.76 * Math.min(1, Math.max(0, max - min) / 13)) * (0.72 + 0.28 * Math.min(1, contrast / 12)) * lightness;
        const last = samples2.at(-1);
        if (last && d - last.y < radius * 4) {
          if (weight > last.weight) {
            last.weight = weight;
            last.y = d;
          }
        } else samples2.push({ x: t + 0.5, y: d, weight });
      }
      samples2.sort((a, b2) => b2.weight - a.weight);
      for (const mark of samples2.slice(0, 7)) {
        if (reverse) mark.y = depth - mark.y;
        points.push(mark);
      }
    }
    if (points.length < n * 0.148) return;
    const tol = Math.max(2, Math.max(w, h) * 35e-4);
    const mid = (from + to) / 2, reach = span * 0.4;
    const hist = new Float32Array(Math.ceil((depth + 2 * reach) / tol) + 4);
    const dm = tol * 1.3 / (to - from);
    let best = 0, m = 0, b = 0;
    for (let slope = -0.65; slope < 0.65; slope += dm) {
      hist.fill(0);
      for (const p of points) {
        const z = (p.y - slope * (p.x - mid) + reach) / tol;
        const k = z | 0;
        hist[k] += (1 - z + k) * p.weight;
        hist[k + 1] += (z - k) * p.weight;
      }
      for (let k = 1; k < hist.length - 1; k++) {
        let score = hist[k] + 0.5 * (hist[k - 1] + hist[k + 1]);
        if (expected !== void 0)
          score *= Math.max(0.2, 1 - Math.abs(tol * k - reach - expected) / depth * 3.75);
        if (!vertical) score *= Math.max(0.65, 1 - Math.abs(slope) * 0.66);
        if (score > best) {
          best = score;
          m = slope;
          b = tol * k - reach - m * mid;
        }
      }
    }
    if (best < n * 0.045) return;
    for (const range of [1.6 * tol, tol, tol * 0.7]) {
      let k = 0, xx = 0, xy = 0, x = 0, y = 0;
      for (const p of points) {
        if (Math.abs(p.y - m * p.x - b) > range) continue;
        k++;
        xx += p.x * p.x;
        xy += p.x * p.y;
        x += p.x;
        y += p.y;
      }
      if (k < n * (vertical ? 0.135 : 0.24)) return;
      const denominator = k * xx - x * x;
      if (denominator <= 0) return;
      m = (k * xy - x * y) / denominator;
      if (Math.abs(m) > 0.7) return;
      b = (y - m * x) / k;
    }
    const extents = points.filter((p) => Math.abs(p.y - m * p.x - b) < tol);
    if (extents.length < 2 || extents[extents.length - 1].x - extents[0].x < (to - from) * 0.16) return;
    return { m, b, start: extents[0].x, end: extents[extents.length - 1].x };
  }
  function distantEdges(image, light2) {
    const { width: w, height: h } = image;
    const hue = paperDirection(image);
    const left = distantEdge(image, light2, true, false, h * 0.16, h * 0.84, hue);
    if (!left) return;
    const right = distantEdge(image, light2, true, true, h * 0.16, h * 0.84, hue);
    if (!right || Math.abs(left.m - right.m) > 0.55) return;
    const a = left.b + left.m * h * 0.5, z = right.b + right.m * h * 0.5;
    if (z - a < 0.115 * w || a < 0 || z > w) return;
    const from = a + (z - a) * 0.14, to = z - (z - a) * 0.14;
    const top = distantEdge(image, light2, false, false, from, to, hue, Math.min(left.start, right.start));
    if (!top) return;
    const bottom = distantEdge(image, light2, false, true, from, to, hue, Math.max(left.end, right.end));
    if (!bottom || Math.abs(top.m - bottom.m) > 0.55) return;
    return { left, right, top, bottom };
  }
  function reliableSurround(image, light2, pts) {
    const { data, width: w, height: h } = image;
    const side = (i) => Math.hypot(pts[i].x - pts[(i + 1) % 4].x, pts[i].y - pts[(i + 1) % 4].y);
    const unit = Math.min(side(0), side(1), side(2), side(3));
    if (side(0) * side(1) > w * h * 0.55 || unit < Math.min(w, h) * 0.195 || side(0) / side(2) > 1.75 || side(2) / side(0) > 1.75 || side(1) / side(3) > 1.75 || side(3) / side(1) > 1.75)
      return false;
    const colors = [[], [], []];
    const deltas = [];
    let dark = 0, total = 0, obscured = 0, variance = 0;
    for (let i = 0; i < 4; i++) {
      const a = pts[i], b = pts[(i + 1) % 4];
      const dx = (a.y - b.y) / side(i), dy = (b.x - a.x) / side(i);
      const changes = [[], [], []];
      let ok = 0;
      const r = Math.max(2, unit * 0.017);
      for (let j = 0; j < 36; j++) {
        const f = (j + 1) / 37, x = a.x * (1 - f) + b.x * f, y = a.y * (1 - f) + b.y * f;
        const at = (s) => {
          const col = Math.floor(x + dx * s * r), row = Math.floor(y + dy * s * r);
          return col >= 0 && col < w && row >= 0 && row < h ? row * w + col : -1;
        };
        const inside = at(1), outside = at(-1), away = at(-2.7);
        if (inside < 0 || outside < 0 || away < 0) continue;
        for (let k = 0; k < 3; k++) changes[k].push(data[4 * inside + k] - data[4 * outside + k]);
        const inner = light2[inside], outer = light2[outside];
        if (outer < 95) dark++;
        if (Math.abs(light2[away] - outer) > 30) obscured++;
        variance += Math.min(40, Math.abs(light2[away] - outer));
        if (inner < 125 || inner + 36 < outer || Math.abs(light2[away] - outer) > 24) continue;
        let rise = 0, drop = 0;
        let lo = 255, hi = -255;
        for (let k = 0; k < 3; k++) {
          const a2 = data[4 * inside + k] - data[4 * outside + k];
          const z = data[4 * inside + k] - data[4 * away + k];
          lo = Math.min(lo, Math.max(a2, z));
          hi = Math.max(hi, Math.min(a2, z));
          rise += Math.max(0, Math.min(a2, z));
          drop += Math.max(0, -a2);
        }
        if (rise > 9 && drop < 1.36 * rise || hi - lo > 12) {
          ok++;
          for (let k = 0; k < 3; k++) colors[k].push(data[4 * outside + k]);
        }
      }
      if (ok < 18) return false;
      const rgb = changes.map((a2) => a2.sort((a3, b2) => a3 - b2)[a2.length >> 1]);
      const l = (rgb[0] + rgb[1] + rgb[2]) / 3;
      deltas.push(rgb.map((c) => c - l));
      total += ok;
    }
    if (total < 36 * 4 * 0.8 || obscured > 7 || dark > 7 && dark < 132 || variance > 900) return false;
    const med = [0, 1, 2].map((k) => {
      const a = deltas.map((s) => s[k]).sort((a2, b) => a2 - b);
      return (a[1] + a[2]) * 0.5;
    });
    const energy = med.reduce((e, m) => e + m * m, 0);
    if (energy > 90 && deltas.some((side2) => side2.reduce((v, c, i) => v + c * med[i], 0) < 0.2 * energy))
      return false;
    for (const channel of colors) {
      channel.sort((a, b) => a - b);
      if (channel[Math.floor(total * 0.82)] - channel[Math.floor(total * 0.18)] > 65) return false;
    }
    return true;
  }

  // src/sheet.ts
  function edge(image, light2, white, vertical, reverse) {
    const { width: w, height: h, data } = image;
    const span = vertical ? h : w, depth = vertical ? w : h;
    const step = (vertical ? 1 : w) * (reverse ? -1 : 1);
    const points = [];
    const radius = Math.max(1, Math.round(depth * 2e-3));
    const n = 64;
    for (let i = 0; i < n; i++) {
      const t = Math.floor(span * (0.215 + 0.57 * (i + 0.5) / n));
      const start = (vertical ? t * w : t) + (reverse ? (depth - 1) * Math.abs(step) : 0);
      const base = start + step * Math.floor(depth * 8e-3);
      const desk = light2[base];
      let best = 0, where = 0;
      for (let d = radius * 3; d < depth * 0.405; d++) {
        const p = start + step * d;
        const l = p - step * radius, r = p + step * radius;
        const inside = light2[r], outside = light2[l];
        if (inside < Math.max(125, 0.74 * white) || outside - desk > 48 || desk - outside > 106) continue;
        const noise = Math.abs(light2[r + step * radius * 2] - inside);
        if (noise > 24 || Math.abs(light2[l - step * radius * 2] - outside) > 65) continue;
        const a = 4 * l, b2 = 4 * r;
        const contrast = Math.abs(data[b2] - data[a]) + Math.abs(data[b2 + 1] - data[a + 1]) + Math.abs(data[b2 + 2] - data[a + 2]);
        if (contrast < 24 || Math.abs(data[b2] - data[b2 + 2]) > 72) continue;
        const farL = 4 * (p - step * radius * 3);
        const farR = 4 * (p + step * radius * 3);
        let stable = 0;
        for (let k = 0; k < 3; k++) {
          const rise = data[b2 + k] - data[a + k];
          const farRise = data[farR + k] - data[farL + k];
          if (rise * farRise > 0) stable += Math.min(Math.abs(rise), Math.abs(farRise));
        }
        if (stable < 14) continue;
        const gradient = Math.abs(light2[p] - light2[p - step]);
        const bias = Math.max(data[b2], data[b2 + 1], data[b2 + 2]) - Math.min(data[b2], data[b2 + 1], data[b2 + 2]);
        const score = stable - Math.min(bias, 32) * 1.5 - noise * 1.5 + Math.min(gradient * 1.6, stable * 0.7) - Math.abs(outside - desk) * 0.62 - 60 * d / depth;
        if (score > best) {
          best = score;
          where = d;
        }
      }
      if (where) points.push({ x: t + 0.5, y: reverse ? depth - where : where });
    }
    if (points.length < n * 0.37) return;
    const tol = Math.max(1.65, depth * 26e-4);
    let support = 0, m = 0, b = 0;
    for (let i = 0; i < points.length; i += 2) {
      const a = points[i];
      for (let j = i + 10; j < points.length; j += 2) {
        const z = points[j];
        const slope = (z.y - a.y) / (z.x - a.x);
        if (Math.abs(slope) > 0.58) continue;
        const intercept = a.y - slope * a.x;
        let hits = 0;
        for (const p of points) if (Math.abs(p.y - slope * p.x - intercept) < tol) hits++;
        if (hits > support) {
          support = hits;
          m = slope;
          b = intercept;
        }
      }
    }
    if (support < n * 0.34) return;
    for (const range of [tol, Math.max(1.25, tol * 0.55)]) {
      let k = 0, xx = 0, xy = 0, x = 0, y = 0;
      for (const p of points) {
        if (Math.abs(p.y - m * p.x - b) > range) continue;
        k++;
        xx += p.x * p.x;
        xy += p.x * p.y;
        x += p.x;
        y += p.y;
      }
      if (k < n * 0.31) return;
      m = (k * xy - x * y) / (k * xx - x * x);
      b = (y - m * x) / k;
    }
    return { m, b };
  }
  function intersection(v, h) {
    const x = (v.b + v.m * h.b) / (1 - v.m * h.m);
    return { x, y: h.m * x + h.b };
  }
  function aspect(points, w, h, measured, distant) {
    const [a, b, c, d] = points.map(({ x: x2, y: y2 }) => ({ x: x2 - w / 2, y: y2 - h / 2 }));
    const ex = b.x - c.x, ey = b.y - c.y, fx = d.x - c.x, fy = d.y - c.y;
    const gx = a.x - b.x + c.x - d.x, gy = a.y - b.y + c.y - d.y;
    const det = ex * fy - fx * ey;
    const p = (gx * fy - fx * gy) / det, q = (ex * gy - gx * ey) / det;
    const u = (1 + p) * b.x - a.x, v = (1 + p) * b.y - a.y, x = (1 + q) * d.x - a.x, y = (1 + q) * d.y - a.y;
    const area = Math.max(w, h) ** 2;
    const f2 = -(u * x + v * y) / (p * q);
    const guess = (distant ? 0.86 : 1) * area;
    if (distant) {
      const cosine = (u * x + v * y + guess * p * q) / Math.sqrt((u * u + v * v + guess * p * p) * (x * x + y * y + guess * q * q));
      if (Math.abs(cosine) > 0.085) return;
    } else if (!(f2 > 0.3 * area && f2 < 4 * area)) return measured;
    const trust = distant ? f2 > 0.4 * area && f2 < 2.25 * area ? Math.min(0.7, Math.abs(p * q) * 45) : 0 : Math.min(0.85, Math.abs(p * q) * 100);
    const focal = trust ? guess + (f2 - guess) * trust : guess;
    const ratio = Math.sqrt((u * u + v * v + focal * p * p) / (x * x + y * y + focal * q * q));
    return Math.abs(ratio / measured - 1) < (distant ? 0.48 : 0.095) ? ratio : measured;
  }
  function closeEdges(image, light2, white) {
    if (white < 150) return;
    const left = edge(image, light2, white, true, false);
    if (!left) return;
    const right = edge(image, light2, white, true, true);
    if (!right || Math.abs(left.m - right.m) > 0.46) return;
    const top = edge(image, light2, white, false, false);
    if (!top) return;
    const bottom = edge(image, light2, white, false, true);
    if (!bottom || Math.abs(top.m - bottom.m) > 0.46) return;
    if (Math.abs(left.m + right.m + top.m + bottom.m) > 0.55) return;
    return { left, right, top, bottom };
  }
  function detect(image, light2, white, distant) {
    const { width: w, height: h } = image;
    const edges = distant ? distantEdges(image, light2) : closeEdges(image, light2, white);
    if (!edges) return;
    const { left, right, top, bottom } = edges;
    const pts = [
      intersection(left, top),
      intersection(right, top),
      intersection(right, bottom),
      intersection(left, bottom)
    ];
    if (pts.some(
      (p) => !Number.isFinite(p.x + p.y) || p.x < 0.01 * w || p.y < 0.01 * h || p.x > 0.99 * w || p.y > 0.99 * h
    ))
      return;
    const length = (i) => Math.hypot(pts[i].x - pts[(i + 1) % 4].x, pts[i].y - pts[(i + 1) % 4].y);
    const width = (length(0) + length(2)) * 0.5, height = (length(1) + length(3)) * 0.5;
    if (pts[0].x >= pts[1].x || pts[0].y >= pts[3].y || pts[3].x >= pts[2].x || pts[1].y >= pts[2].y) return;
    if (distant) {
      if (width < w * 0.12 || height < h * 0.14 || width * height < w * h * 0.036 || width / height < 0.32 || width / height > 3)
        return;
      if (!reliableSurround(image, light2, pts)) return;
    } else {
      if (width < w * 0.385 || height < h * 0.39 || width * height < w * h * 0.19) return;
      if (!consistentDesk(image, light2, white, pts)) return;
    }
    const angle = Number(
      ((Math.atan(left.m) + Math.atan(right.m) - Math.atan(top.m) - Math.atan(bottom.m)) * 45 / Math.PI).toFixed(2)
    );
    const rad = angle * Math.PI / 180, cos = Math.cos(rad), sin = Math.sin(rad);
    const corners = pts.map(({ x, y }) => ({
      x: 0.5 + ((x - w / 2) * cos - (y - h / 2) * sin) / w,
      y: 0.5 + ((y - h / 2) * cos + (x - w / 2) * sin) / h
    }));
    const projected = aspect(pts, w, h, width / height, distant);
    if (!projected || !Number.isFinite(projected)) return;
    const ratio = projected / (w / h);
    const dx = 0.5 * Math.min(1, ratio), dy = 0.5 * Math.min(1, 1 / ratio);
    const scale = Math.min(1, Math.max(length(0), length(1), length(2), length(3)) / Math.max(w, h));
    const columns2 = pts.map((p) => p.x / w);
    const rows2 = pts.map((p) => p.y / h);
    const frame = {
      left: Math.min(...columns2),
      right: Math.max(...columns2),
      top: Math.min(...rows2),
      bottom: Math.max(...rows2)
    };
    return {
      angle,
      corners,
      capture: { aspect: projected, scale, frame },
      box: { left: 0.5 - dx, right: 0.5 + dx, top: 0.5 - dy, bottom: 0.5 + dy }
    };
  }
  function consistentDesk(image, light2, white, pts) {
    const { width: w, height: h } = image;
    const tones = [], tints = [];
    for (let i = 0; i < 4; i++) {
      const tone = [], tint = [];
      const a = pts[i], b = pts[(i + 1) % 4];
      let ok = 0, paper = 0;
      for (let j = 0; j < 50; j++) {
        const t = 0.045 + 0.91 * j / 49;
        const x = a.x + t * (b.x - a.x), y = a.y + t * (b.y - a.y);
        const at = (s) => Math.floor(y + s * (h / 2 - y)) * w + Math.floor(x + s * (w / 2 - x));
        const inner = at(0.018), outer = at(-0.016);
        const margin2 = Math.min(x / w, y / h, 1 - x / w, 1 - y / h);
        const beyond = at(-Math.min(0.07, 1.8 * margin2));
        tone.push(light2[beyond]);
        tint.push(image.data[beyond * 4] - image.data[beyond * 4 + 2]);
        if (light2[inner] < white * 0.73) continue;
        let difference = 0;
        for (let c = 0; c < 3; c++)
          difference += Math.abs(image.data[4 * inner + c] - image.data[4 * outer + c]);
        if (difference >= 23) ok++;
        if (light2[outer] > white * 0.9 && Math.abs(image.data[outer * 4] - image.data[outer * 4 + 2]) < 24)
          paper++;
      }
      if (ok < 24 || paper > 36) return;
      tones.push(tone.sort((a2, b2) => a2 - b2)[25]);
      tints.push(tint.sort((a2, b2) => a2 - b2)[25]);
    }
    const range = Math.max(...tones) - Math.min(...tones);
    const cast = Math.max(...tints) - Math.min(...tints);
    if (range > 84 || cast > 48 || range > 55 && cast > 26) return;
    return true;
  }
  function findSheet(image, light2, white, digital = false) {
    if (Math.min(image.width, image.height) < 340) return;
    const sheet = detect(image, light2, white, false);
    if (sheet || digital) return sheet;
    return detect(image, light2, white, true);
  }

  // src/clean.ts
  function cleanPhoto(image, analysis, geometry, strength) {
    const { width, height, sx, sy } = geometry;
    const region = {
      x: width * (sx - 1) / 2,
      y: height * (sy - 1) / 2,
      pageWidth: width * sx,
      pageHeight: height * sy
    };
    cleanScan(image, analysis, region, strength);
  }
  function smooth(x) {
    const t = clamp(x);
    return t * t * (3 - 2 * t);
  }
  function texture(x, y, grain) {
    let n = Math.imul(x + 317, 7446907) ^ Math.imul(y + 173, 83057437);
    n = Math.imul(n ^ n >>> 16, 73244475);
    return ((n & 255) + (n >>> 8 & 255) - 255) / 128 * grain;
  }
  function cleanScan(image, analysis, region, strength = 1) {
    const { width, height, data } = image;
    const w = region?.pageWidth ?? width, h = region?.pageHeight ?? height;
    const x0 = region?.x ?? 0, y0 = region?.y ?? 0;
    const { stock, print, box, capture } = analysis;
    if (!stock) return;
    const { color, folds, field, frame, rim: rim2 } = stock;
    const safeLeft = Math.max(frame.left, rim2?.left ?? 0);
    const safeRight = Math.min(frame.right, rim2?.right ?? 1);
    const safeTop = Math.max(frame.top, rim2?.top ?? 0);
    const safeBottom = Math.min(frame.bottom, rim2?.bottom ?? 1);
    const grain = stock.grain * 0.52;
    const slope = Math.sin(analysis.angle * Math.PI / 180);
    const cos = Math.cos(analysis.angle * Math.PI / 180);
    const [red, green, blue] = color;
    const white = light(red, green, blue);
    const row = new Float32Array(3 * width);
    const left = print?.left ?? 0, right = print?.right ?? 1;
    const top = print?.top ?? 0, bottom = print?.bottom ?? 1;
    const framed = frame.top > 0 || frame.bottom < 1 || frame.left > 0 || frame.right < 1;
    for (let y = 0; y < height; y++) {
      const fy = (y + y0 + 0.5) / h;
      const rotatedLeft = 0.5 - 0.5 * cos - (fy - 0.5) * h / w * slope;
      if (fy >= frame.top && fy <= frame.bottom) paperRow(field, fy, row, x0, w);
      const vertical = Math.min(fy - safeTop, safeBottom - fy);
      const clearTop = Math.min(0.031, top - frame.top - 0.012);
      const clearBottom = Math.min(0.025, frame.bottom - bottom - 0.012);
      const offPage = Math.max(
        smooth((clearTop - fy + frame.top) / 0.012),
        smooth((clearBottom - frame.bottom + fy) / 0.012)
      );
      for (let x = 0; x < width; x++) {
        const fx = (x + x0 + 0.5) / w, p = (y * width + x) * 4;
        const edge2 = Math.min(fx - safeLeft, safeRight - fx);
        const distance = Math.min(edge2, vertical);
        const noise = distance < 0.07 || folds[0] && fx < foldWidth || folds[1] && fx > 1 - foldWidth ? texture(x + x0, y + y0, grain) : 0;
        if (distance < 0 || offPage >= 1) {
          data[p] += strength * (red + noise - data[p]);
          data[p + 1] += strength * (green + noise - data[p + 1]);
          data[p + 2] += strength * (blue + noise - data[p + 2]);
          continue;
        }
        const i = x * 3, r = data[p], g = data[p + 1], b = data[p + 2];
        const lr = row[i], lg = row[i + 1], lb = row[i + 2];
        const v = light(r, g, b), local = light(lr, lg, lb);
        const rel = v / Math.max(local, 1);
        const saturation = Math.max(Math.abs(r - g - rel * (lr - lg)), Math.abs(g - b - rel * (lg - lb)));
        const paperLike = clamp((52 - saturation) / 37) * clamp((rel - 0.48) / 0.4);
        const outside = Math.max(left - fx, fx - right);
        const marginDistance = capture && box ? Math.min(distance, fx - box.left, box.right - fx, fy - box.top, box.bottom - fy) : distance;
        const feather = 1 - smooth(marginDistance / (framed ? 0.064 : 0.053));
        const margin2 = outside > 0.011 && edge2 < 0.095 ? smooth((outside - 0.011) / 0.03) * (1 - smooth((edge2 - 0.047) / 0.048)) : 0;
        let blank = Math.max(offPage, feather * paperLike, margin2 * paperLike);
        if (framed) blank = Math.max(blank, margin2, feather * smooth((outside - 3e-3) / 9e-3));
        const adjust = (framed || capture ? 0.88 + 0.12 * feather : 0.72 + 0.28 * feather) * paperLike;
        let rr = r + (red - lr) * adjust, gg = g + (green - lg) * adjust, bb = b + (blue - lb) * adjust;
        const side = fx < 0.5 ? 0 : 1;
        const fold = folds[side], d = Math.min(fx, 1 - fx);
        if (fold && d < foldWidth) {
          const bg = interpolateFold(fold, d, fy);
          const shade = clamp((white - bg - 1) / (white * 0.18));
          const weight = smooth((foldWidth - d) / 0.07) * shade;
          const normalized = clamp(v / Math.max(1, bg - Math.min(17, bg * 0.22) * shade));
          const value = 1 - (1 - normalized) * smooth((bg - 26) / 21);
          const pigment = smooth((saturation - 48) / 46) * smooth((bg / white - 0.52) / 0.31);
          const mix = weight * (1 - pigment);
          rr += (red * value - rr) * mix;
          gg += (green * value - gg) * mix;
          bb += (blue * value - bb) * mix;
          const aligned = rotatedLeft + fx * cos;
          const clear = box ? Math.max(box.left - aligned, aligned - box.right) : outside;
          const buffer = analysis.ruled ? 0.028 : 0.013;
          const beyond = smooth((clear - buffer) / 0.012);
          const inShadow = 1 - smooth((d - 0.11) / 0.095);
          const fading = clamp((normalized - 0.52) / 0.28) * (1 - pigment);
          blank = Math.max(
            blank,
            inShadow * beyond,
            smooth((30 - bg) / 14),
            inShadow * fading * clamp((white - bg + 4) / 20)
          );
          if (weight > 0.9 && normalized > 0.54)
            blank = Math.max(blank, smooth((normalized - 0.54) / 0.32) * (1 - pigment));
          if (bg < white * 0.5 && normalized > 0.52) blank = Math.max(blank, smooth((normalized - 0.52) / 0.33));
        }
        data[p] = r + strength * (rr - r + (red + noise - rr) * blank);
        data[p + 1] = g + strength * (gg - g + (green + noise - gg) * blank);
        data[p + 2] = b + strength * (bb - b + (blue + noise - bb) * blank);
      }
    }
  }

  // src/projection.ts
  function transform(corners, w, h, angle) {
    const cos = Math.cos(angle), sin = Math.sin(angle);
    const [a, b, c, d] = corners.map(({ x, y }) => {
      const u = (x - 0.5) * w, v = (y - 0.5) * h;
      return { x: u * cos + v * sin + (w - 1) / 2, y: v * cos - u * sin + (h - 1) / 2 };
    });
    const ex = b.x - c.x, ey = b.y - c.y;
    const fx = d.x - c.x, fy = d.y - c.y;
    const gx = a.x - b.x + c.x - d.x, gy = a.y - b.y + c.y - d.y;
    const det = ex * fy - fx * ey;
    const p = (gx * fy - fx * gy) / det, q = (ex * gy - gx * ey) / det;
    return {
      a: (1 + p) * b.x - a.x,
      b: (1 + q) * d.x - a.x,
      c: a.x,
      d: (1 + p) * b.y - a.y,
      e: (1 + q) * d.y - a.y,
      f: a.y,
      p,
      q
    };
  }
  function project(source, analysis, geometry, region) {
    const { width: w, height: h, data } = source;
    const { width, height, dx, dy, sx, sy, angle } = geometry;
    const box = analysis.box;
    const measured = analysis.angle * (Math.PI / 180);
    const matrix = transform(analysis.corners, region?.pageWidth ?? w, region?.pageHeight ?? h, measured);
    if (region) {
      matrix.a -= region.x * matrix.p;
      matrix.b -= region.x * matrix.q;
      matrix.c -= region.x;
      matrix.d -= region.y * matrix.p;
      matrix.e -= region.y * matrix.q;
      matrix.f -= region.y;
    }
    const du = 1 / ((box.right - box.left) * sx * width);
    const dv = 1 / ((box.bottom - box.top) * sy * height);
    const sin = Math.sin(angle - measured), cos = Math.cos(angle - measured);
    const first = 0.5 - dx - width / 2;
    const top = 0.5 - dy - height / 2;
    const stepU = du * cos, stepV = -dv * sin;
    const stepX = matrix.a * stepU + matrix.b * stepV;
    const stepY = matrix.d * stepU + matrix.e * stepV;
    const stepS = matrix.p * stepU + matrix.q * stepV;
    const image = new ImageData(width, height);
    const out = image.data, row = w * 4;
    const { paper, stock, capture } = analysis;
    for (let y = 0; y < height; y++) {
      const u0 = (first * cos + (top + y) * sin - (box.left - 0.5) * sx * width) * du;
      const v0 = ((top + y) * cos - first * sin - (box.top - 0.5) * sy * height) * dv;
      let rx = matrix.a * u0 + matrix.b * v0 + matrix.c;
      let ry = matrix.d * u0 + matrix.e * v0 + matrix.f;
      let s = 1 + matrix.p * u0 + matrix.q * v0;
      for (let x = 0; x < width; x++, rx += stepX, ry += stepY, s += stepS) {
        const col = rx / s, line = ry / s;
        const i = (y * width + x) * 4;
        const outside = capture && (Math.abs(u0 + x * stepU - 0.5) > 0.4975 || Math.abs(v0 + x * stepV - 0.5) > 0.4975);
        if (outside || col < 0 || col >= w - 1 || line < 0 || line >= h - 1) {
          const noise = stock ? texture(x, y, stock.grain * 0.52) : 0;
          for (let k = 0; k < 3; k++) out[i + k] = paper[k] + noise;
        } else {
          const ix = col | 0, iy = line | 0;
          const u = col - ix, t = line - iy;
          const pos = row * iy + 4 * ix;
          for (let k = 0; k < 3; k++) {
            const j = pos + k;
            const a = data[j] + u * (data[j + 4] - data[j]);
            const b = data[j + row] + u * (data[j + row + 4] - data[j + row]);
            out[i + k] = a + t * (b - a);
          }
        }
        out[i + 3] = 255;
      }
    }
    return image;
  }

  // src/rules.ts
  function middle(values) {
    return values.sort((a, b) => a - b)[values.length >> 1];
  }
  function fit(points, depth) {
    if (points.length < 30) return;
    const slopes = [];
    for (let i = 0; i < points.length; i++) {
      for (let j = i + 1; j < points.length; j++) {
        const dx = points[j].x - points[i].x;
        if (dx > 0.22) slopes.push((points[j].y - points[i].y) / dx);
      }
    }
    if (!slopes.length) return;
    const slope = middle(slopes);
    const origin = middle(points.map(({ x: x2, y: y2 }) => y2 - slope * x2));
    let xx = 0, xy = 0, x = 0, y = 0, n = 0;
    for (const p of points) {
      if (Math.abs(p.y - origin - p.x * slope) * depth > 1.65) continue;
      n++;
      x += p.x;
      y += p.y;
      xx += p.x * p.x;
      xy += p.x * p.y;
    }
    if (n < 30 || n < points.length * 0.72) return;
    const m = (xy - x * y / n) / (xx - x * x / n);
    if (!Number.isFinite(m) || Math.abs(m) > 0.035) return;
    return { m, b: (y - m * x) / n };
  }
  function measureRules(lightness, w, h, angle, bounds) {
    const sin = Math.sin(angle), cos = Math.cos(angle);
    function stroke(vertical, edge2, from, to) {
      const depth = vertical ? w : h;
      const span = vertical ? h : w;
      const points = [];
      const band = Math.ceil(depth * 0.018);
      const center = Math.floor(edge2 * depth);
      for (let i = 0; i < 48; i++) {
        const pos = from + (to - from) * (i + 2) / 51;
        const t = pos * span - span / 2;
        let weight = 0, offset = 0, width = 0;
        let closest = Infinity, hit = 0;
        for (let j = center - band; j <= center + band; j++) {
          const normal = j + 0.5 - depth / 2;
          const x = vertical ? normal : t, y = vertical ? t : normal;
          const px = Math.floor(x * cos + y * sin + w / 2);
          const py = Math.floor(y * cos - x * sin + h / 2);
          const value = px < 0 || px >= w || py < 0 || py >= h ? 255 : lightness[py * w + px];
          if (value < 197) {
            const k = 230 - value;
            const u = px + 0.5 - w / 2, v = py + 0.5 - h / 2;
            offset += k * (vertical ? u * cos - v * sin : u * sin + v * cos);
            weight += k;
            width++;
          } else if (weight) {
            const mean = 0.5 + offset / (weight * depth);
            const distance = Math.abs(mean - edge2);
            if (width <= Math.max(4, depth * 6e-3) && weight > 85 && distance < closest) {
              hit = mean;
              closest = distance;
            }
            weight = width = offset = 0;
          }
        }
        if (hit) points.push({ x: pos, y: hit });
      }
      return fit(points, depth);
    }
    const { left, right, top, bottom } = bounds;
    const a = stroke(true, left, top, bottom);
    const b = stroke(true, right, top, bottom);
    const c = stroke(false, top, left, right);
    const d = stroke(false, bottom, left, right);
    if (!a || !b || !c || !d) return;
    function intersect(vertical, horizontal) {
      const x = (vertical.b + vertical.m * horizontal.b) / (1 - vertical.m * horizontal.m);
      return { x, y: horizontal.b + x * horizontal.m };
    }
    const corners = [intersect(a, c), intersect(b, c), intersect(b, d), intersect(a, d)];
    const [tl, tr, br, bl] = corners;
    const box = {
      left: (tl.x + bl.x) / 2,
      right: (tr.x + br.x) / 2,
      top: (tl.y + tr.y) / 2,
      bottom: (bl.y + br.y) / 2
    };
    const drift = Math.max(
      Math.abs(tl.x - bl.x) * w,
      Math.abs(tr.x - br.x) * w,
      Math.abs(tl.y - tr.y) * h,
      Math.abs(bl.y - br.y) * h
    );
    return { box, corners: drift > 0.65 ? corners : void 0 };
  }

  // src/alignment.ts
  var radians = Math.PI / 180;
  function axis(lightness, w, h, vertical, region, checking) {
    const span = vertical ? h : w, depth = vertical ? w : h;
    const step = Math.max(1, Math.round(span / 480));
    const stride = vertical ? 1 : w;
    const start = Math.max(1, Math.ceil((vertical ? region.left : region.top) * depth));
    const end = Math.min(depth - 1, Math.floor((vertical ? region.right : region.bottom) * depth));
    const first = Math.ceil((vertical ? region.top : region.left) * span);
    const last = Math.floor((vertical ? region.bottom : region.right) * span);
    const pad = Math.ceil(span * (vertical ? 0.065 : 0.17)) + 4, length = depth + pad * 2;
    const along = [], across2 = [];
    for (let j = first; j < last; j += step) {
      let p = vertical ? j * w + start : start * w + j;
      for (let k = start; k < end; k++, p += stride) {
        const a = lightness[p - stride], b = lightness[p];
        if (a < 158 === b < 158 || Math.abs(a - b) < 15) continue;
        along.push((j - span / 2) * (vertical ? -1 : 1));
        across2.push(k - 1 + (158 - a) / (b - a) + pad + (b > a ? length : 0));
      }
    }
    if (along.length < 150) return null;
    const projection = new Float32Array(2 * length);
    const xs = Float32Array.from(along), ys = Float32Array.from(across2);
    const skip = Math.max(1, xs.length / 21e3);
    function score(degrees) {
      projection.fill(0);
      const slope = Math.tan(degrees * radians);
      for (let i = 0; i < xs.length; i += skip) {
        const row = ys[i | 0] + xs[i | 0] * slope;
        const k = row | 0;
        projection[k] += 1 - (row - k);
        projection[k + 1] += row - k;
      }
      let sum = 0;
      for (let i = 1; i < projection.length; i++) sum += projection[i] * (projection[i] + projection[i - 1]);
      return sum;
    }
    const scores = [];
    let best = 0, base = 0;
    for (let i = -50; i <= 50; i++) {
      const value = score(i / 10);
      scores.push(value);
      if (value > best) {
        best = value;
        base = i / 10;
      }
    }
    const zero = scores[50];
    const typical = scores.slice().sort((a, b) => a - b)[50];
    const wide = [];
    const wideSearch = checking === void 0 || Math.abs(checking) >= 4.7;
    if (!vertical && wideSearch && (Math.abs(base) >= 4.7 || best < typical * 1.32)) {
      for (let k = 26; k <= 90; k++) {
        for (const degrees of [-k / 5, k / 5]) {
          const value = score(degrees);
          wide.push({ degrees, value });
          if (value > best) {
            best = value;
            base = degrees;
          }
        }
      }
    }
    let angle = base;
    for (let k = -10; k <= 10; k++) {
      const a = base + k / 100, value = score(a);
      if (value > best) {
        best = value;
        angle = a;
      }
    }
    let runner = Math.max(...scores.filter((_, i) => Math.abs(i / 10 - 5 - angle) > 0.45));
    for (const { degrees, value } of wide) {
      if (Math.abs(degrees - angle) > 0.45) runner = Math.max(runner, value);
    }
    const gain = best / zero;
    const confidence = best / typical;
    const distinct = best / runner;
    if (checking === void 0 && Math.abs(angle) >= 4.99 && (vertical || Math.abs(angle) >= 17.98 || confidence < 1.58 || gain < 1.4 || distinct < 1.18))
      return null;
    if (confidence < 1.08 || distinct < 1.018) return null;
    return { angle, confidence, gain, distinct };
  }
  function angleOf(lightness, w, h, frame) {
    const region = {
      top: Math.max(0.034, frame.top + 0.016),
      bottom: Math.min(0.966, frame.bottom - 0.016),
      left: Math.max(0.065, frame.left + 0.014),
      right: Math.min(0.935, frame.right - 0.014)
    };
    const horizontal = axis(lightness, w, h, false, region);
    const vertical = axis(lightness, w, h, true, region);
    if (horizontal && vertical && Math.abs(horizontal.angle - vertical.angle) < 0.24 && vertical.confidence > 1.23 && vertical.distinct > 1.08 && horizontal.gain > 1.025 && horizontal.confidence < 1.2)
      return Number(horizontal.angle.toFixed(2));
    let chosen = horizontal;
    if (vertical && vertical.confidence > 1.32 && vertical.distinct > 1.09 && (!horizontal || horizontal.confidence < 1.25 && vertical.confidence > horizontal.confidence * 1.5))
      chosen = vertical;
    if (!chosen || chosen.gain < 1.009 || chosen.confidence < 1.15 && chosen.distinct < 1.055) return 0;
    if (Math.abs(chosen.angle) > 1.2 && chosen.confidence < 1.22 && chosen.distinct < 1.1) return 0;
    if (Math.abs(chosen.angle) > 2 && chosen.distinct < 1.42) {
      const range = region.bottom - region.top;
      let agreement = 0, conflict = 0;
      for (let j = 0; j < 3; j++) {
        const band = axis(
          lightness,
          w,
          h,
          chosen === vertical,
          {
            ...region,
            top: region.top + range * j / 3,
            bottom: region.top + range * (j + 1) / 3
          },
          chosen.angle
        );
        if (!band || band.confidence < 1.13) continue;
        if (Math.abs(band.angle - chosen.angle) < 0.45) agreement++;
        else if (band.confidence > 1.28 && Math.abs(band.angle - chosen.angle) > 1.4) conflict++;
      }
      if (agreement < 2 || conflict) return 0;
    }
    return Number(chosen.angle.toFixed(2));
  }
  function findInk(raster, luma, stock) {
    const { width: w, height: h, data } = raster;
    const { field, folds, frame, color } = stock;
    const row = new Float32Array(w * 3);
    const lightness = new Uint8Array(w * h).fill(255);
    const ink = new Uint8Array(w * h);
    const first = Math.max(1, Math.ceil(w * Math.max(frame.left, stock.rim?.left ?? 0))), last = Math.min(w - 1, Math.floor(w * Math.min(frame.right, stock.rim?.right ?? 1)));
    const guard = Math.min(0.016, (frame.bottom - frame.top) * 0.022);
    const start = Math.max(1, Math.ceil(h * Math.max(0.021, frame.top + guard))), end = Math.min(h - 1, Math.floor(h * Math.min(0.979, frame.bottom - guard)));
    const white = light(...color);
    for (let y = start; y < end; y++) {
      const fy = (y + 0.5) / h;
      paperRow(field, fy, row);
      for (let x = first; x < last; x++) {
        const p = y * w + x;
        const dist = Math.min(x, w - 1 - x) / w;
        const map = folds[x < w / 2 ? 0 : 1];
        const k = x * 3;
        let bg = light(row[k], row[k + 1], row[k + 2]);
        if (map && dist < foldWidth) bg = Math.min(bg, interpolateFold(map, dist, fy));
        if (bg < Math.min(34, white * 0.17)) continue;
        const v = luma[p] / bg;
        lightness[p] = Math.min(255, Math.round(255 * v));
        const i = p * 4;
        const chroma = Math.max(
          Math.abs(data[i] - data[i + 1] - v * (row[k] - row[k + 1])),
          Math.abs(data[i + 1] - data[i + 2] - v * (row[k + 1] - row[k + 2]))
        );
        if (v < 0.46 + 0.29 * clamp((bg / white - 0.4) * 2.5) || chroma > 45 && bg > white * 0.86) ink[p] = 1;
      }
    }
    return { ink, lightness };
  }
  function components(ink, w, h, stock) {
    const { frame, folds } = stock;
    const white = light(...stock.color);
    const queue = new Uint32Array(w * h);
    const minSize = Math.max(5, Math.round(w * h * 6e-6));
    const neighbours = [-w - 1, -w, -w + 1, -1, 1, w - 1, w, w + 1];
    let count = 0;
    for (let i = w; i < ink.length - w; i++) {
      if (ink[i] !== 1) continue;
      let head = 0, tail = 1, x0 = w, x1 = 0, y0 = h, y1 = 0;
      queue[0] = i;
      ink[i] = 2;
      while (head < tail) {
        const p = queue[head++];
        const y = p / w | 0, x = p - y * w;
        x0 = Math.min(x0, x);
        x1 = Math.max(x1, x);
        y0 = Math.min(y0, y);
        y1 = Math.max(y1, y);
        for (let k = 0; k < 8; k++) {
          const q = p + neighbours[k];
          if (ink[q] === 1) {
            queue[tail++] = q;
            ink[q] = 2;
          }
        }
      }
      const near = Math.min(x0 / w - frame.left, frame.right - x1 / w);
      const edge2 = near < 0.052;
      const scratch = edge2 && (y1 - y0 > 0.59 * h || near < 0.033 && y1 - y0 > Math.max(h * 0.024, (x1 - x0) * 6)) && x1 - x0 < 0.026 * w;
      const rim2 = frame.top > 0.065 && frame.bottom < 0.935 && near < 0.043 && x1 - x0 < 0.022 * w;
      const cx = (x0 + x1 + 1) / (2 * w);
      const fold = folds[cx < 0.5 ? 0 : 1];
      const shadow = fold && near < 0.055 && tail < 22e-5 * w * h && interpolateFold(fold, Math.min(cx, 1 - cx), (y0 + y1 + 1) / (2 * h)) < white * (near < 0.025 && x1 - x0 < w * 0.01 ? 0.88 : 0.7);
      const speck = shadow || near < 9e-3 && tail < 7e-5 * w * h;
      const sliver = (y1 < h * 0.034 || y0 > h * 0.966) && edge2;
      if (tail < minSize || scratch || sliver || speck || rim2) {
        for (let p = 0; p < tail; p++) ink[queue[p]] = 0;
      } else count += tail;
    }
    return count;
  }
  function margin(counts, reverse, threshold) {
    const length = counts.length;
    const window = Math.max(3, Math.ceil(length * 0.012));
    const at = (i) => reverse ? length - 1 - i : i;
    let sum = 0;
    for (let i = 0; i < length; i++) {
      sum += counts[at(i)];
      if (i >= window) sum -= counts[at(i - window)];
      if (sum >= threshold) {
        let k = Math.max(0, i - window + 1);
        while (k < i && !counts[at(k)]) k++;
        return at(k);
      }
    }
    return -1;
  }
  function block(counts, threshold, amount, vertical) {
    const start = margin(counts, false, threshold), end = margin(counts, true, threshold);
    function trim(from, step) {
      let sum = 0, gap = 0;
      for (let d = 0; d < counts.length * (vertical ? 0.12 : 0.17); d++) {
        const i = from + d * step;
        if (i < 0 || i >= counts.length) break;
        sum += counts[i];
        if (sum > Math.min(counts.length * 0.7, amount * (vertical ? 9e-3 : 6e-3))) break;
        gap = counts[i] ? 0 : gap + 1;
        if (gap > counts.length * (vertical ? 0.012 : 0.023)) {
          let j = i + step;
          while (j >= 0 && j < counts.length && !counts[j]) j += step;
          if (j >= 0 && j < counts.length && Math.abs(j - from) < counts.length * 0.17) return j;
          break;
        }
      }
      return from;
    }
    const first = trim(start, 1), last = trim(end, -1);
    return [first / counts.length, (last + 1) / counts.length];
  }
  function rules(counts, extent, first, last) {
    const n = counts.length;
    function strongest(from, to) {
      let peak = 0, position2 = 0;
      for (let i = Math.max(2, Math.floor(n * from)); i < Math.min(n - 2, n * to); i++) {
        const value = counts[i - 1] + counts[i] + counts[i + 1];
        if (value > peak) {
          peak = value;
          position2 = (i + 0.5 + (counts[i + 1] - counts[i - 1]) / value) / n;
        }
      }
      return peak > extent * 0.56 ? position2 : null;
    }
    const a = strongest(first - 4e-3, first + 0.026);
    const b = strongest(last - 0.026, last + 4e-3);
    return a !== null && b !== null && b - a > 0.45 ? [a, b] : null;
  }
  function limits(ink, lightness, w, h, angle, amount) {
    const sin = Math.sin(angle * radians), cos = Math.cos(angle * radians);
    const columns2 = new Uint32Array(w), rows2 = new Uint32Array(h), aligned = new Uint32Array(w), levels = new Uint32Array(h);
    const midX = (w - 1) / 2, midY = (h - 1) / 2;
    let above = h, below = 0;
    for (let y2 = 0; y2 < h; y2++)
      for (let x2 = 0; x2 < w; x2++) {
        if (!ink[y2 * w + x2]) continue;
        const col = Math.round((x2 - midX) * cos - (y2 - midY) * sin + midX);
        const row = (x2 - midX) * sin + (y2 - midY) * cos + midY;
        columns2[x2]++;
        rows2[y2]++;
        if (col >= 0 && col < w) aligned[col]++;
        if (row >= 0 && row < h - 1) levels[Math.round(row)]++;
        above = Math.min(above, row);
        below = Math.max(below, row);
      }
    const threshold = Math.max(10, Math.min(h * 0.052, amount * 55e-5));
    const [a, b] = block(columns2, threshold, amount, false);
    const [left, right] = block(aligned, threshold, amount, false);
    const [top, bottom] = block(levels, threshold, amount, true);
    const print = {
      left: a,
      right: b,
      top: margin(rows2, false, threshold) / h,
      bottom: (margin(rows2, true, threshold) + 1) / h
    };
    const x = rules(aligned, h, left, right), y = rules(levels, w, top, bottom);
    const ruled = !!(x && y);
    const edges = x && y ? { left: x[0], right: x[1], top: y[0], bottom: y[1] } : { left, right, top, bottom };
    const frame = ruled ? measureRules(lightness, w, h, angle * radians, edges) : void 0;
    const box = frame?.box ?? edges;
    const center = (l, r) => Number(((1 - l - r) * 50).toFixed(2));
    const clipped = above < 0 || below >= h;
    return {
      print,
      box,
      ruled,
      corners: frame?.corners,
      clipped,
      shift: center(box.left, box.right),
      unrotatedShift: center(a, b)
    };
  }
  function protectMargins(luma, w, h, stock, print) {
    const white = light(...stock.color);
    const inset = Math.ceil(w * 0.08);
    const band = Math.ceil(h * 0.034);
    function marks(reverse) {
      let start = 0, ink = 0;
      for (let d = 1; d < band; d++) {
        const y = reverse ? h - 1 - d : d;
        let dark = 0, paper = 0;
        for (let i = y * w + inset; i < (y + 1) * w - inset; i++) {
          if (luma[i] < white * 0.67) dark++;
          else if (luma[i] > white * 0.86) paper++;
        }
        if (!dark || dark > w * 0.18 || paper < w * 0.62) {
          start = ink = 0;
          continue;
        }
        if (!start) start = d;
        ink += dark;
        if (d - start >= 2 && ink >= Math.max(5, w * h * 4e-6)) return Math.max(0, start - 2) / h;
      }
    }
    if (!stock.frame.top) {
      const top = marks(false);
      if (top !== void 0) {
        print.top = Math.min(print.top, top);
        if (stock.rim) stock.rim.top = Math.min(stock.rim.top, top);
      }
    }
    if (stock.frame.bottom === 1) {
      const bottom = marks(true);
      if (bottom !== void 0) {
        print.bottom = Math.max(print.bottom, 1 - bottom);
        if (stock.rim) stock.rim.bottom = Math.max(stock.rim.bottom, 1 - bottom);
      }
    }
  }
  function measure(raster) {
    const { width: w, height: h } = raster;
    const { luma, color, grain, digital } = sample(raster);
    const untouched = {
      angle: 0,
      shift: 0,
      unrotatedShift: 0,
      review: true,
      paper: color,
      stock: null,
      aspect: w / h
    };
    if (w < 150 || h < 150) return untouched;
    const white = light(...color);
    const sheet = findSheet(raster, luma, white, digital && (white > 240 || grain < 0.18));
    if (sheet) {
      const captured = { ...untouched, ...sheet, print: sheet.box, review: false };
      const corrected = project(raster, captured, {
        width: w,
        height: h,
        dx: 0,
        dy: 0,
        sx: 1,
        sy: 1,
        angle: sheet.angle * radians
      });
      const stock2 = photographedPaper(corrected, sheet.box);
      if (stock2)
        return {
          ...captured,
          paper: stock2.color,
          stock: stock2,
          ink: inkProfile(corrected, stock2.color, sheet.box)
        };
    }
    if (digital && w > h) return untouched;
    const stock = describe(raster, luma, color, grain);
    function levelOnly() {
      if (light(...color) < 162 || Math.max(...color) - Math.min(...color) > 72) return untouched;
      const text = axis(luma, w, h, false, { left: 0.08, right: 0.92, top: 0.08, bottom: 0.92 });
      if (!text || text.confidence < 1.75 || text.distinct < 1.3 || text.gain < 1.04) return untouched;
      return { ...untouched, angle: Number(text.angle.toFixed(2)) };
    }
    if (!stock) return levelOnly();
    const { ink, lightness } = findInk(raster, luma, stock);
    const amount = components(ink, w, h, stock);
    const { frame } = stock;
    if (amount < w * h * 28e-5)
      return {
        ...untouched,
        stock: frame.top || frame.left || frame.right < 1 || frame.bottom < 1 ? stock : null
      };
    let angle = angleOf(lightness, w, h, frame);
    let { print, box, ruled, corners, shift, unrotatedShift, clipped } = limits(
      ink,
      lightness,
      w,
      h,
      angle,
      amount
    );
    if (!corners && !clipped) {
      const detected = plate(lightness, w, h, print, stock);
      if (detected) {
        angle = detected.angle;
        box = detected.box;
        corners = detected.corners;
        ruled = true;
        shift = Number(((1 - box.left - box.right) * 50).toFixed(2));
      }
    }
    protectMargins(luma, w, h, stock, print);
    if (corners) {
      const sin = Math.sin(angle * radians), cos = Math.cos(angle * radians);
      for (const point of corners) {
        const x = 0.5 + (point.x - 0.5) * cos + (point.y - 0.5) * sin * h / w;
        const y = 0.5 + (point.y - 0.5) * cos - (point.x - 0.5) * sin * w / h;
        print.left = Math.min(print.left, x);
        print.right = Math.max(print.right, x);
        print.top = Math.min(print.top, y);
        print.bottom = Math.max(print.bottom, y);
      }
    }
    const span = print.right - print.left;
    const origin = (1 - frame.left - frame.right) * 50;
    if (span > 0.983 && !frame.top && !frame.left && frame.right === 1 && frame.bottom === 1) return levelOnly();
    if (span > 0.983 || span < 0.13 || Math.abs(shift - origin) > 15 || Math.abs(unrotatedShift - origin) > 15)
      return {
        ...untouched,
        stock: frame.top || frame.left || frame.right < 1 || frame.bottom < 1 ? stock : null
      };
    return {
      angle: clipped ? 0 : angle,
      shift: clipped ? unrotatedShift : shift,
      unrotatedShift,
      review: clipped || Math.abs(shift - origin) > 12 || Math.abs(angle) > 3 || print.left < 6e-3 || print.right > 0.994,
      paper: stock.color,
      stock,
      ink: inkProfile(raster, stock.color, frame),
      print,
      box,
      ruled,
      corners: clipped ? void 0 : corners,
      aspect: w / h
    };
  }

  // src/defaults.ts
  var defaults = {
    straighten: true,
    center: true,
    match: true,
    clean: true,
    strength: 100,
    showThrough: true,
    sharpen: 20,
    contrast: 0,
    deyellow: 0
  };

  // src/registration.ts
  function activeLayout(options, layout) {
    return options.match && (!layout?.photo || options.straighten) ? layout : void 0;
  }
  function median(values) {
    values.sort((a, b) => a - b);
    const i = values.length >> 1;
    return values.length % 2 ? values[i] : (values[i - 1] + values[i]) / 2;
  }
  function dimensions(a) {
    const { stock, box, print, aspect: aspect2 } = a;
    if (a.capture || !stock || !box || !print) return;
    const frame = stock.frame;
    const fit2 = Math.min(2.3, 1 / Math.max(frame.right - frame.left, frame.bottom - frame.top));
    const width = box.right - box.left;
    const height = box.bottom - box.top;
    if (width < 0.12 || height < 0.12) return;
    return { width, height, fit: fit2, aspect: aspect2, ruled: a.ruled, box, print };
  }
  function register(pages, sizes = []) {
    const metrics = Object.values(pages).map(dimensions).filter((v) => v !== void 0);
    const formats = sizes.filter(Boolean);
    const photos = Object.values(pages).flatMap((p) => p.capture ? [p.capture.aspect] : []);
    const result = {};
    for (const [key, a] of Object.entries(pages)) {
      const index = Number(key);
      const size = sizes[index];
      if (a.capture && a.box) {
        const peers2 = photos.filter((r) => Math.abs(Math.log(r / a.capture.aspect)) < 0.042);
        const ratio2 = median(peers2);
        const edge2 = size ? Math.max(size.width, size.height) : 792;
        result[index] = {
          photo: true,
          width: 1 / (a.box.right - a.box.left),
          height: 1 / (a.box.bottom - a.box.top),
          offset: 0,
          size: { width: edge2 * Math.min(1, ratio2), height: edge2 * Math.min(1, 1 / ratio2) }
        };
        continue;
      }
      const m = dimensions(a);
      if (!m) continue;
      const { width, height, aspect: aspect2, box, print, fit: fit2 } = m;
      const peers = metrics.filter(
        (other) => Math.abs(other.aspect / aspect2 - 1) < 0.075 && other.ruled === m.ruled && Math.abs(other.width * other.fit / (width * fit2) - 1) < 0.092 && Math.abs(other.height * other.fit / (height * fit2) - 1) < 0.115
      );
      const similar = size ? formats.filter(
        (s) => Math.abs(s.width / size.width - 1) < 0.055 && Math.abs(s.height / size.height - 1) < 0.055 && Math.abs(s.width / s.height / aspect2 - 1) < 0.05
      ) : [];
      const format = similar.length > 1 ? {
        width: median(similar.map((s) => s.width)),
        height: median(similar.map((s) => s.height))
      } : size;
      const targetAspect = format ? format.width / format.height : aspect2;
      const ratio = targetAspect / aspect2;
      let sx = fit2 / Math.max(1, ratio), sy = sx * ratio;
      const repeated = peers.length >= 2 && width < 0.95 && aspect2 < 1.14;
      if (repeated) {
        const target = median(peers.map((p) => p.width * p.fit));
        sx = target / width;
        sy = sx * ratio;
        if (m.ruled) {
          const exact = median(peers.map((p) => p.height * p.fit)) / height;
          if (Math.abs(exact / sy - 1) < 0.032) sy = exact;
        }
      }
      const sameLayout = repeated && (height * fit2 > 0.48 || peers.length >= 3);
      const from = sameLayout ? (box.top + box.bottom) / 2 : (a.stock.frame.top + a.stock.frame.bottom) / 2;
      const dy = Math.max(-0.12, Math.min(0.12, 0.5 - from));
      const safety = Math.max(
        1,
        sx * (Math.max(box.right, print.right) - Math.min(box.left, print.left)) / 0.978,
        sy * (Math.max(box.bottom, print.bottom) - Math.min(box.top, print.top)) / 0.978
      );
      sx /= safety;
      sy /= safety;
      const offset = Math.min(
        0.49 / sy - Math.max(print.bottom, box.bottom) + 0.5,
        Math.max(dy, -0.49 / sy - Math.min(print.top, box.top) + 0.5)
      );
      result[index] = { width: sx, height: sy, offset, size: format };
    }
    return result;
  }

  // src/restoration.ts
  function surface(width, height) {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) throw new Error("Can\u2019t draw this page in your browser.");
    return ctx;
  }
  function extendPaper(ctx, analysis) {
    const { paper, stock } = analysis;
    ctx.fillStyle = "rgb(" + paper.join(",") + ")";
    if (stock && stock.grain > 0.3) {
      const tile = surface(112, 112);
      const patch = tile.createImageData(112, 112);
      for (let i = 0; i < 112 * 112; i++) {
        const n = texture(i % 112, i / 112 | 0, stock.grain * 0.52);
        for (let c = 0; c < 3; c++) patch.data[4 * i + c] = paper[c] + n;
        patch.data[4 * i + 3] = 255;
      }
      tile.putImageData(patch, 0, 0);
      ctx.fillStyle = ctx.createPattern(tile.canvas, "repeat") ?? ctx.fillStyle;
    }
    ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  }
  function position(analysis, options, override = {}) {
    const angle = override.angle ?? (options.straighten ? analysis.angle : 0);
    const frame = analysis.stock?.frame;
    const paperCenter = frame && options.match && analysis.box ? (1 - frame.left - frame.right) * 50 : 0;
    const shift = override.shift ?? (options.center ? angle ? analysis.shift : analysis.unrotatedShift : paperCenter);
    const turn = Math.abs(angle) * radians;
    const fit2 = !analysis.box && angle ? 1 / (Math.cos(turn) + Math.sin(turn) * Math.max(analysis.aspect, 1 / analysis.aspect)) : 1;
    return { angle, shift, fit: fit2 };
  }
  function compose(source, analysis, options, override = {}, registration, prepared) {
    const { width: w, height: h } = source;
    const { angle, shift, fit: fit2 } = position(analysis, options, override);
    const layout = activeLayout(options, registration);
    const factor = layout?.size ? layout.size.width / layout.size.height : w / h;
    const edge2 = Math.max(w, h);
    const width = Math.max(1, Math.round(edge2 * Math.min(factor, 1)));
    const height = Math.max(1, Math.round(edge2 * Math.min(1 / factor, 1)));
    const rectify = !!(analysis.box && analysis.corners && options.straighten);
    const out = rectify ? surface(w, h) : surface(Math.max(1, width), Math.max(1, height));
    const strength = options.clean && analysis.stock ? clamp(options.strength / 100) : 0;
    const amount = analysis.capture ? 0 : strength;
    const cleanup = analysis.capture && rectify ? strength : 0;
    let cleaned = prepared;
    if (amount && !cleaned) {
      const pixels = source.getContext("2d").getImageData(0, 0, w, h);
      cleanScan(pixels, analysis);
      const copy = surface(w, h);
      copy.putImageData(pixels, 0, 0);
      cleaned = copy.canvas;
    }
    const sx = layout?.width ?? fit2, sy = layout?.height ?? fit2;
    const dx = shift / 100 * width * (analysis.capture ? 1 : sx);
    const dy = (layout?.offset ?? 0) * height * sy;
    if (rectify) {
      out.translate(w / 2, h / 2);
    } else {
      if (angle || dx || dy || sx < 1 || sy < 1) extendPaper(out, analysis);
      out.imageSmoothingQuality = "high";
      out.translate(width / 2 + dx, height / 2 + dy);
      out.scale(width / w * sx, height / h * sy);
      if (angle) out.rotate(angle * radians);
    }
    if (amount < 1) out.drawImage(source, -w / 2, -h / 2);
    if (amount && cleaned) {
      out.globalAlpha = amount;
      out.drawImage(cleaned, -w / 2, -h / 2);
      if (!prepared) cleaned.width = 0;
    }
    out.resetTransform();
    out.globalAlpha = 1;
    const geometry = rectify ? { width, height, sx, sy, dx, dy, angle: angle * radians } : void 0;
    const needsTone = options.contrast || options.deyellow || analysis.ink && (options.sharpen || options.showThrough && analysis.ink.bleed);
    return {
      canvas: out.canvas,
      filter: geometry || needsTone ? { tone: options, geometry, cleanup } : void 0
    };
  }
  function finish(image, analysis, filter) {
    const output = filter.geometry ? project(image, analysis, filter.geometry) : image;
    if (filter.cleanup && filter.geometry) cleanPhoto(output, analysis, filter.geometry, filter.cleanup);
    finishScan(output, analysis.paper, analysis.ink, filter.tone);
    return output;
  }
  function applyPixels(canvas, pixels) {
    if (canvas.width !== pixels.width) canvas.width = pixels.width;
    if (canvas.height !== pixels.height) canvas.height = pixels.height;
    canvas.getContext("2d").putImageData(pixels, 0, 0);
    return canvas;
  }
  function restore(...args) {
    const { canvas, filter } = compose(...args);
    if (!filter) return canvas;
    const image = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height);
    return applyPixels(canvas, finish(image, args[1], filter));
  }

  // src/index.ts
  function analyzePage(source) {
    const { width, height } = source;
    if (!width || !height) throw new Error("Choose a page with nonzero dimensions.");
    const scale = Math.min(1, 1440 / Math.max(width, height));
    const ctx = surface(Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale)));
    try {
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(source, 0, 0, ctx.canvas.width, ctx.canvas.height);
      return measure(ctx.getImageData(0, 0, ctx.canvas.width, ctx.canvas.height));
    } finally {
      ctx.canvas.width = 0;
    }
  }
  function restorePage(source, options = {}, override = {}) {
    const analysis = analyzePage(source);
    return restore(source, analysis, { ...defaults, ...options }, override, register([analysis])[0]);
  }
  return __toCommonJS(index_exports);
})();
