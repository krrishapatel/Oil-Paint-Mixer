// Decides where every brushstroke goes: big brushes first, then smaller ones only where the picture still
// looks wrong (Hertzmann 1998). Strokes follow the shapes, using the direction of the edges around them.
import { linearToOklab } from './color.js';
import { PaintCanvas, loadPaint, over } from './canvas.js';

function blur(src, w, h, n, sigma) {
  if (sigma < 0.4) return src.slice();
  const r = Math.max(1, Math.round((Math.sqrt(4 * sigma * sigma + 1) - 1) / 2)), d = 2 * r + 1;
  let a = src.slice(), b = new Float32Array(src.length);
  const pass = (from, to, count, step, lines, jump) => {
    for (let l = 0; l < lines; l++) for (let c = 0; c < n; c++) {
      const at = (i) => (l * jump + Math.min(count - 1, Math.max(0, i)) * step) * n + c;
      let sum = 0; for (let i = -r; i <= r; i++) sum += from[at(i)];
      for (let i = 0; i < count; i++) { to[at(i)] = sum / d; sum += from[at(i + r + 1)] - from[at(i - r)]; }
    }
  };
  for (let i = 0; i < 3; i++) { pass(a, b, w, 1, h, w); pass(b, a, h, w, w, 1); }
  return a;
}

const toLab = (rgb) => { const out = new Float32Array(rgb.length); for (let i = 0; i < rgb.length; i += 3) { const v = linearToOklab([rgb[i], rgb[i + 1], rgb[i + 2]]); out[i] = v[0]; out[i + 1] = v[1]; out[i + 2] = v[2]; } return out; };

// Which way the brush should travel at each point: along edges, never across them.
function flow(lab, w, h, sigma) {
  const J = new Float32Array(w * h * 3);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x, l = x ? i - 1 : i, r = x < w - 1 ? i + 1 : i, u = y ? i - w : i, d = y < h - 1 ? i + w : i;
    for (let c = 0; c < 3; c++) {
      const gx = lab[r * 3 + c] - lab[l * 3 + c], gy = lab[d * 3 + c] - lab[u * 3 + c];
      J[i * 3] += gx * gx; J[i * 3 + 1] += gx * gy; J[i * 3 + 2] += gy * gy;
    }
  }
  const s = blur(J, w, h, 3, sigma), out = new Float32Array(w * h);
  for (let i = 0; i < out.length; i++) out[i] = 0.5 * Math.atan2(2 * s[i * 3 + 1], s[i * 3] - s[i * 3 + 2]) + Math.PI / 2;
  return out;
}

// Every color the painter can reach with these piles: each pile, and any two piles brushed together.
export function loadPalette(piles, white) {
  const share = (list, n) => { const total = list.reduce((s, x) => s + x.parts, 0); return list.map((x) => ({ tube: x.tube, parts: (x.parts * n) / total })); };
  const out = piles.map((list, i) => ({ ...loadPaint(list, white), from: [i] }));
  piles.forEach((a, i) => piles.forEach((b, j) => {
    if (i < j) out.push({ ...loadPaint([...share(a, 1), ...share(b, 1)], white), from: [i, j], half: true });
    if (i !== j) out.push({ ...loadPaint([...share(a, 3), ...share(b, 1)], white), from: [i, j] });
  }));
  return out;
}

export const LAYERS = [
  { name: 'Underpainting', gray: true, brush: 0.045, load: 0.55, off: 0, long: 8 },
  { name: 'Block in', brush: 0.03, load: 0.8, off: 0.03, long: 9 },
  { name: 'Shapes', brush: 0.0135, load: 0.95, off: 0.035, long: 9 },
  { name: 'Shapes', brush: 0.0065, load: 1, off: 0.035, long: 10, most: 9000 },
  { name: 'Details', brush: 0.0032, load: 1.1, off: 0.04, long: 9, most: 14000 },
];
const TONES = ['darks', 'middle tones', 'lights'];

// Yields one layer at a time: { name, strokes }, where a stroke is { points, r, load, seed, paint, tone }.
export function* planStrokes(rgb, w, h, palette, grays, seed = 5) {
  const canvas = new PaintCanvas(w, h), size = Math.max(w, h);
  const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
  for (const layer of LAYERS) {
    const r = Math.max(1.6, size * layer.brush), paints = layer.gray ? grays : palette;
    const goal = toLab(blur(rgb, w, h, 3, r * 0.45)), now = toLab(blur(canvas.rgb, w, h, 3, r * 0.3)), way = flow(goal, w, h, Math.max(2.5, r * 1.1));
    const gap = (a, i, b, j) => Math.hypot(a[i] - b[j], a[i + 1] - b[j + 1], a[i + 2] - b[j + 2]);
    // One candidate per grid cell, at the spot that is most wrong.
    const step = Math.max(2, Math.round(r * (layer.gray ? 0.9 : 0.95))), starts = [];
    for (let y0 = 0; y0 < h; y0 += step) for (let x0 = 0; x0 < w; x0 += step) {
      let sum = 0, n = 0, worst = -1, at = 0;
      for (let y = y0; y < Math.min(h, y0 + step); y++) for (let x = x0; x < Math.min(w, x0 + step); x++) {
        const i = y * w + x, e = gap(goal, i * 3, now, i * 3); sum += e; n++;
        if (e > worst) { worst = e; at = i; }
      }
      if (sum / n >= layer.off) starts.push({ at: layer.off ? at : Math.min(h - 1, y0 + (step >> 1)) * w + Math.min(w - 1, x0 + (step >> 1)), e: sum / n });
    }
    if (starts.length > layer.most) starts.sort((a, b) => b.e - a.e);
    const strokes = [];
    for (const { at } of starts) {
      if (strokes.length >= layer.most) break;
      const want = [goal[at * 3], goal[at * 3 + 1], goal[at * 3 + 2]], under = [canvas.rgb[at * 3], canvas.rgb[at * 3 + 1], canvas.rgb[at * 3 + 2]];
      // Pick the paint that lands closest once it's on top of what's already there.
      let paint = 0, near = Infinity;
      paints.forEach((p, k) => {
        const got = linearToOklab(over(p, layer.load * 0.9, under)), e = layer.gray ? Math.abs(got[0] - want[0]) : Math.hypot(got[0] - want[0], got[1] - want[1], got[2] - want[2]);
        if (e < near) { near = e; paint = k; }
      });
      // Leave it alone if no paint here would get closer.
      if (!layer.gray && near > gap(goal, at * 3, now, at * 3) - 0.008) continue;
      let x = at % w, y = (at / w) | 0, px = 0, py = 0;
      const points = [x, y], turn = rnd() < 0.5 ? Math.PI : 0;
      for (let k = 0; k < layer.long; k++) {
        const i = (y | 0) * w + (x | 0), angle = way[i];
        let dx = Math.cos(angle), dy = Math.sin(angle);
        if (k === 0 ? turn : dx * px + dy * py < 0) { dx = -dx; dy = -dy; }
        if (k) { dx = 0.6 * dx + 0.4 * px; dy = 0.6 * dy + 0.4 * py; const l = Math.hypot(dx, dy) || 1; dx /= l; dy /= l; }
        x += dx * r; y += dy * r;
        if (x < 0 || y < 0 || x >= w || y >= h) break;
        // Stop where the picture turns into a different color.
        const j = ((y | 0) * w + (x | 0)) * 3, drift = Math.hypot(goal[j] - want[0], goal[j + 1] - want[1], goal[j + 2] - want[2]);
        if (k > 0 && drift > (layer.gray ? 0.16 : 0.045)) break;
        if (k > 1 && !layer.gray && drift > gap(goal, j, now, j)) break;
        points.push(x, y); px = dx; py = dy;
      }
      const L = want[0];
      strokes.push({ points: points.map((v) => Math.round(v * 10) / 10), r, load: layer.load, seed: (rnd() * 4294967296) >>> 0, paint, tone: L < 0.42 ? 0 : L < 0.7 ? 1 : 2, order: rnd() });
    }
    // Dark to light, in small patches the way a hand moves around.
    const patch = size / 5, spot = new Map();
    const key = (s) => { const k = `${s.tone},${(s.points[0] / patch) | 0},${(s.points[1] / patch) | 0}`; if (!spot.has(k)) spot.set(k, rnd()); return spot.get(k); };
    strokes.forEach((s) => { s.group = key(s); });
    strokes.sort((a, b) => a.tone - b.tone || a.group - b.group || a.order - b.order);
    for (const s of strokes) { canvas.lay(s, paints[s.paint]); delete s.group; delete s.order; }
    yield { name: layer.name, gray: !!layer.gray, strokes, tones: TONES, canvas };
  }
}
