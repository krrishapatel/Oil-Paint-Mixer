// Splits a photo into areas of similar color, one pile of paint each.
import { linearToOklab, oklabToLinear, toLinear } from './color.js';

const LINEAR = Float64Array.from({ length: 256 }, (_, i) => toLinear(i / 255));

function random(seed) { return () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; }; }

function smooth(lab, w, h) {
  // Averages each pixel with neighbors of a similar color, so brush texture goes and edges stay.
  const out = new Float32Array(lab.length), r = 2;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 3;
    let L = 0, A = 0, B = 0, sum = 0;
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
      const yy = y + dy, xx = x + dx;
      if (yy < 0 || xx < 0 || yy >= h || xx >= w) continue;
      const j = (yy * w + xx) * 3;
      const d = (lab[i] - lab[j]) ** 2 + (lab[i + 1] - lab[j + 1]) ** 2 + (lab[i + 2] - lab[j + 2]) ** 2;
      const k = Math.exp(-d / 0.005);
      L += k * lab[j]; A += k * lab[j + 1]; B += k * lab[j + 2]; sum += k;
    }
    out[i] = L / sum; out[i + 1] = A / sum; out[i + 2] = B / sum;
  }
  return out;
}

// Color differences count for more than light and dark, so a small red sleeve isn't lost in the shadows.
const CHROMA = 2;

function cluster(lab, count) {
  const n = lab.length / 3, step = Math.max(1, Math.floor(n / 12000)), pts = [];
  for (let i = 0; i < n; i += step) pts.push([lab[i * 3], lab[i * 3 + 1] * CHROMA, lab[i * 3 + 2] * CHROMA]);
  const rnd = random(7), dist = (a, b) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
  let win = null;
  for (let run = 0; run < 4; run++) {
    let mid = [pts[Math.floor(rnd() * pts.length)]];
    const near = pts.map((p) => dist(p, mid[0]));
    while (mid.length < count) {
      let pick = rnd() * near.reduce((a, b) => a + b, 0), i = 0;
      while (i < pts.length - 1 && (pick -= near[i]) > 0) i++;
      mid.push(pts[i]);
      pts.forEach((p, j) => { near[j] = Math.min(near[j], dist(p, pts[i])); });
    }
    let cost = 0;
    for (let it = 0; it < 25; it++) {
      const sum = mid.map(() => [0, 0, 0, 0]);
      cost = 0;
      for (const p of pts) {
        let b = 0, bd = Infinity;
        mid.forEach((m, k) => { const d = dist(p, m); if (d < bd) { bd = d; b = k; } });
        cost += bd; const s = sum[b]; s[0] += p[0]; s[1] += p[1]; s[2] += p[2]; s[3]++;
      }
      mid = sum.map((s, k) => (s[3] ? [s[0] / s[3], s[1] / s[3], s[2] / s[3]] : mid[k]));
    }
    if (!win || cost < win.cost) win = { cost, mid };
  }
  return win.mid;
}

function patches(map, w, h) {
  const id = new Int32Array(map.length).fill(-1), found = [], stack = [];
  for (let s = 0; s < map.length; s++) {
    if (id[s] >= 0) continue;
    const me = found.length, cells = [], touch = new Map();
    id[s] = me; stack.push(s);
    while (stack.length) {
      const i = stack.pop(), x = i % w; cells.push(i);
      for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) {
        if (j < 0 || j >= map.length) continue;
        if (map[j] !== map[s]) touch.set(map[j], (touch.get(map[j]) || 0) + 1);
        else if (id[j] < 0) { id[j] = me; stack.push(j); }
      }
    }
    found.push({ area: map[s], cells, touch });
  }
  return found;
}

// Where to print the number: the cell deepest inside the biggest patch.
function labelSpot(cells, w, h) {
  const inside = new Set(cells); let ring = cells, last = cells[0];
  while (ring.length) {
    last = ring[ring.length >> 1];
    const next = ring.filter((i) => i % w > 0 && i % w < w - 1 && [i - 1, i + 1, i - w, i + w].every((j) => inside.has(j)));
    if (next.length === ring.length) break;
    const keep = new Set(next); for (const i of ring) if (!keep.has(i)) inside.delete(i);
    ring = next;
  }
  return [last % w, Math.floor(last / w)];
}

export function findAreas(rgba, w, h, count) {
  let lab = new Float32Array(w * h * 3);
  for (let i = 0; i < w * h; i++) lab.set(linearToOklab([LINEAR[rgba[i * 4]], LINEAR[rgba[i * 4 + 1]], LINEAR[rgba[i * 4 + 2]]]), i * 3);
  lab = smooth(lab, w, h);
  const mid = cluster(lab, count), map = new Uint8Array(w * h);
  for (let i = 0; i < map.length; i++) {
    let bd = Infinity;
    for (let k = 0; k < mid.length; k++) {
      const m = mid[k], d = (lab[i * 3] - m[0]) ** 2 + (lab[i * 3 + 1] * CHROMA - m[1]) ** 2 + (lab[i * 3 + 2] * CHROMA - m[2]) ** 2;
      if (d < bd) { bd = d; map[i] = k; }
    }
  }
  // Specks too small to paint join whichever neighbor they touch most.
  const small = Math.max(6, (w * h) / 2500);
  for (let pass = 0; pass < 3; pass++) {
    for (const p of patches(map, w, h)) {
      if (p.cells.length >= small || !p.touch.size) continue;
      const to = [...p.touch].sort((a, b) => b[1] - a[1])[0][0];
      for (const i of p.cells) map[i] = to;
    }
  }
  const sum = mid.map(() => [0, 0, 0, 0]);
  for (let i = 0; i < map.length; i++) { const s = sum[map[i]]; s[0] += lab[i * 3]; s[1] += lab[i * 3 + 1]; s[2] += lab[i * 3 + 2]; s[3]++; }
  const biggest = mid.map(() => null);
  for (const p of patches(map, w, h)) if (!biggest[p.area] || p.cells.length > biggest[p.area].length) biggest[p.area] = p.cells;
  const order = sum.map((s, k) => ({ k, s })).filter((x) => x.s[3]).sort((a, b) => a.s[0] / a.s[3] - b.s[0] / b.s[3]);
  const renumber = new Uint8Array(count);
  order.forEach((o, i) => { renumber[o.k] = i; });
  for (let i = 0; i < map.length; i++) map[i] = renumber[map[i]];
  return {
    map, w, h,
    areas: order.map(({ k, s }) => ({
      color: oklabToLinear([s[0] / s[3], s[1] / s[3], s[2] / s[3]]).map((v) => Math.min(1, Math.max(0, v))),
      share: s[3] / map.length, spot: labelSpot(biggest[k], w, h),
    })),
  };
}
