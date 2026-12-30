// A canvas that behaves like wet paint: each stroke lets the layer below show through, by Kubelka-Munk theory.
import { TO_RGB, linearToOklab } from './color.js';
import { optics, mix } from './mix.js';

const LEVELS = 24, STEPS = 40, MOST = 2; // paint thickness levels, colors underneath, thickest dab
const COVER = 9; // a full dab of titanium white hides almost everything under it
const GROUND = [0.86, 0.83, 0.76]; // primed canvas

// How strongly each wavelength counts toward red, green and blue.
const SHARE = TO_RGB.map((row) => { const w = row.map((v) => Math.max(0, v)), sum = w.reduce((a, b) => a + b, 0); return w.map((v) => v / sum); });

// Mixed paint, ready to brush on. `list` is [{ tube, parts }].
export function loadPaint(list, white) {
  const total = list.reduce((s, x) => s + x.parts, 0), color = mix(list.map((x) => x.tube), list.map((x) => x.parts), white);
  const S = SHARE.map((w) => list.reduce((s, x) => s + (x.parts / total) * optics(x.tube, white).S.reduce((q, v, k) => q + v * w[k], 0), 0));
  return { color, S, tubes: [...new Set(list.map((x) => x.tube.id))], table: null };
}

// Levels are closer together for thin paint, where a small change shows most.
const level = (t) => Math.min(LEVELS - 1, Math.round(Math.sqrt(Math.max(0, t) / MOST) * (LEVELS - 1)));

// The color of every thickness of this paint over every color underneath.
function tableOf(paint) {
  if (paint.table) return paint.table;
  const out = new Float32Array(3 * LEVELS * (STEPS + 2));
  for (let c = 0; c < 3; c++) {
    const R = Math.min(0.99, Math.max(0.002, paint.color[c])), a = (1 / R + R) / 2, b = Math.sqrt(a * a - 1);
    for (let l = 0; l < LEVELS; l++) {
      const x = b * paint.S[c] * COVER * MOST * (l / (LEVELS - 1)) ** 2;
      for (let g = 0; g < STEPS + 2; g++) {
        const under = (g / STEPS) ** 2, q = x > 1e-6 ? b / Math.tanh(x) : Infinity;
        out[(c * LEVELS + l) * (STEPS + 2) + g] = q === Infinity ? under : (1 - under * (a - q)) / (a - under + q);
      }
    }
  }
  return (paint.table = out);
}

// The color you get from a dab of paint of some thickness over another color.
export function over(paint, thickness, under) {
  const T = tableOf(paint), l = level(thickness);
  return under.map((v, c) => {
    const g = Math.sqrt(Math.min(1, Math.max(0, v))) * STEPS, i = g | 0, at = (c * LEVELS + l) * (STEPS + 2) + i;
    return T[at] + (T[at + 1] - T[at]) * (g - i);
  });
}

// The paint that lands closest to an Oklab color, from a dab over another color. `gray` compares lightness only.
export function nearest(paints, thickness, under, want, gray) {
  const l = level(thickness), row = STEPS + 2, at = [0, 0, 0], part = [0, 0, 0];
  for (let c = 0; c < 3; c++) {
    const g = Math.sqrt(Math.min(1, Math.max(0, under[c]))) * STEPS, i = g | 0;
    at[c] = (c * LEVELS + l) * row + i; part[c] = g - i;
  }
  const [i, j, k] = at, [x, y, z] = part;
  let paint = 0, near = Infinity;
  for (let n = 0; n < paints.length; n++) {
    const T = tableOf(paints[n]), got = linearToOklab([T[i] + (T[i + 1] - T[i]) * x, T[j] + (T[j + 1] - T[j]) * y, T[k] + (T[k + 1] - T[k]) * z]);
    const a = got[0] - want[0], b = got[1] - want[1], d = got[2] - want[2], e = gray ? Math.abs(a) : Math.sqrt(a * a + b * b + d * d);
    if (e < near) { near = e; paint = n; }
  }
  return { paint, near };
}

export class PaintCanvas {
  constructor(w, h) {
    this.w = w; this.h = h;
    this.rgb = new Float32Array(w * h * 3); this.height = new Float32Array(w * h);
    this.stamp = new Float32Array(w * h);
    this.clear();
  }

  clear() { for (let i = 0; i < this.rgb.length; i++) this.rgb[i] = GROUND[i % 3]; this.height.fill(0); }

  // A compact copy to come back to later. Square roots keep the darks precise.
  save() { return { rgb: Uint16Array.from(this.rgb, (v) => Math.sqrt(Math.min(1, Math.max(0, v))) * 65535 + 0.5), height: this.height.slice() }; }
  restore({ rgb, height }) { for (let i = 0; i < rgb.length; i++) this.rgb[i] = (rgb[i] / 65535) ** 2; this.height.set(height); }

  // stroke: { points: [x, y, ...], r, load, seed }. Returns the changed rectangle.
  lay(stroke, paint) {
    const { points: p, r, load } = stroke, { w, h, stamp, rgb, height } = this, T = tableOf(paint);
    let seed = stroke.seed;
    const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
    // Each bristle carries its own amount of paint.
    const hairs = Math.max(3, Math.min(40, Math.round(r * 1.6))), hair = Array.from({ length: hairs + 2 }, () => 0.45 + rnd() * 1.1);
    // Bristles don't all touch down or lift off together, so the ends are ragged.
    const ragged = Array.from({ length: hairs + 2 }, () => rnd() * 0.75 - 0.1), last = p.length - 4;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, length = 0;
    for (let i = 0; i < p.length; i += 2) {
      x0 = Math.min(x0, p[i]); x1 = Math.max(x1, p[i]); y0 = Math.min(y0, p[i + 1]); y1 = Math.max(y1, p[i + 1]);
      if (i) length += Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]);
    }
    x0 = Math.max(0, Math.floor(x0 - r)); y0 = Math.max(0, Math.floor(y0 - r)); x1 = Math.min(w - 1, Math.ceil(x1 + r)); y1 = Math.min(h - 1, Math.ceil(y1 + r));
    if (x1 < x0 || y1 < y0) return null;
    let gone = 0;
    for (let i = 0; i + 3 < p.length || i === 0; i += 2) {
      const ax = p[i], ay = p[i + 1], bx = p[i + 2] ?? ax + 0.01, by = p[i + 3] ?? ay, dx = bx - ax, dy = by - ay, len = Math.hypot(dx, dy) || 0.01;
      const sx = Math.max(x0, Math.floor(Math.min(ax, bx) - r)), ex = Math.min(x1, Math.ceil(Math.max(ax, bx) + r));
      const sy = Math.max(y0, Math.floor(Math.min(ay, by) - r)), ey = Math.min(y1, Math.ceil(Math.max(ay, by) + r));
      for (let y = sy; y <= ey; y++) for (let x = sx; x <= ex; x++) {
        const along = ((x - ax) * dx + (y - ay) * dy) / (len * len), f = Math.min(1, Math.max(0, along));
        const ox = x - ax - f * dx, oy = y - ay - f * dy;
        if (ox * ox + oy * oy > r * r + 1) continue;
        const d = Math.hypot(ox, oy);
        if (d >= r) continue;
        const side = ((x - ax) * dy - (y - ay) * dx) / len / r, at = ((Math.max(-1, Math.min(1, side)) + 1) / 2) * hairs, k = at | 0;
        if (length > r && ((i === 0 && -along * len > r * ragged[k]) || (i >= last && (along - 1) * len > r * ragged[hairs - k]))) continue;
        const bristle = hair[k] + (hair[k + 1] - hair[k]) * (at - k), run = (gone + f * len) / (length || 1), edge = d / r;
        const t = load * bristle * (1 - 0.45 * run * run) * Math.min(1, (1 - edge) * Math.max(2.5, r * 0.5));
        const j = y * w + x;
        if (t > stamp[j]) stamp[j] = t;
      }
      gone += len;
    }
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const j = y * w + x, t = stamp[j];
      if (!t) continue;
      stamp[j] = 0;
      const l = level(t);
      for (let c = 0; c < 3; c++) {
        const v = rgb[j * 3 + c], g = Math.sqrt(v > 1 ? 1 : v < 0 ? 0 : v) * STEPS, i = g | 0, at = (c * LEVELS + l) * (STEPS + 2) + i;
        rgb[j * 3 + c] = T[at] + (T[at + 1] - T[at]) * (g - i);
      }
      height[j] = height[j] * 0.55 + t;
    }
    return [x0, y0, x1, y1];
  }
}
