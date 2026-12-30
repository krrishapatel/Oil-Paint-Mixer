// Paint mixing with Kubelka-Munk theory: every paint absorbs (K) and scatters (S) light, both add up
// in proportion when paints mix, and K/S decides the color you see.
import { BANDS, reflectanceToLinear, hexToLinear, linearToOklab } from './color.js';

const N = BANDS.length;
const t = BANDS.map((l) => (l - 550) / 150);
const toKS = (R) => { R = Math.min(0.995, Math.max(0.003, R)); return (1 - R) ** 2 / (2 * R); };
const toR = (ks) => 1 + ks - Math.sqrt(ks * ks + 2 * ks);

// Small damped least-squares solver for three unknowns.
function solve3(residual, x) {
  let r = residual(x), e = r.reduce((s, v) => s + v * v, 0), damp = 1e-3;
  for (let i = 0; i < 120 && e > 1e-12; i++) {
    const J = x.map((_, k) => { const y = x.slice(); y[k] += 1e-5; return residual(y).map((v, j) => (v - r[j]) / 1e-5); });
    const A = J.map((a) => J.map((b) => a.reduce((s, v, j) => s + v * b[j], 0)));
    const g = J.map((a) => a.reduce((s, v, j) => s + v * r[j], 0));
    let moved = false;
    for (let n = 0; n < 12 && !moved; n++, damp *= 8) {
      const M = A.map((row, a) => row.map((v, b) => (a === b ? v * (1 + damp) + 1e-12 : v)));
      const det = (m) => m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]);
      const D = det(M);
      const y = x.map((v, k) => v - det(M.map((row, a) => row.map((w, b) => (b === k ? g[a] : w)))) / D);
      if (!y.every(Number.isFinite)) continue;
      const q = residual(y), f = q.reduce((s, v) => s + v * v, 0);
      if (f < e) { x = y; r = q; e = f; damp /= 64; moved = true; }
    }
    if (!moved) break;
  }
  return x;
}

// A smooth reflectance curve that reproduces a color (Jakob & Hanika 2019).
export function spectrum(linear) {
  const want = linear.map((v) => Math.min(0.97, Math.max(0.002, v)));
  const curve = (c) => t.map((x) => { const v = c[0] + c[1] * x + c[2] * x * x; return 0.5 + v / (2 * Math.sqrt(1 + v * v)); });
  const y = 2 * (0.21 * want[0] + 0.72 * want[1] + 0.07 * want[2]) - 1;
  const start = [y / Math.sqrt(1 - y * y), 0, 0];
  // Cube roots weigh dark colors the way eyes do.
  const err = (c) => reflectanceToLinear(curve(c)).map((v, i) => Math.cbrt(v) - Math.cbrt(want[i]));
  return curve(solve3(err, start));
}

const cache = new Map();
// K and S for a tube, from its two swatches. White scatters 1 per part, and everything else is relative to it.
export function optics(tube, white) {
  const key = `${tube.mass}|${tube.tint}|${white.mass}`;
  if (cache.has(key)) return cache.get(key);
  const ks = spectrum(hexToLinear(tube.mass)).map(toKS);
  let S = t.map(() => 1);
  if (tube.tint) {
    const w = optics({ mass: white.mass, tint: null }, white).K;
    const want = linearToOklab(hexToLinear(tube.tint));
    const scatter = (p) => t.map((x) => Math.exp(Math.max(-7, Math.min(3, p[0] + p[1] * x + p[2] * x * x))));
    const err = (p) => {
      const s = scatter(p);
      const lab = linearToOklab(reflectanceToLinear(s.map((v, k) => toR((4 * w[k] + v * ks[k]) / (4 + v)))));
      return [...lab.map((v, i) => v - want[i]), p[1] * 0.004, p[2] * 0.004];
    };
    S = scatter(solve3(err, [-1, 0, 0]));
  }
  const out = { K: ks.map((v, k) => v * S[k]), S };
  cache.set(key, out);
  return out;
}

export function mix(tubes, parts, white) {
  const K = new Float64Array(N), S = new Float64Array(N);
  tubes.forEach((tube, i) => {
    if (!parts[i]) return;
    const o = optics(tube, white);
    for (let k = 0; k < N; k++) { K[k] += parts[i] * o.K[k]; S[k] += parts[i] * o.S[k]; }
  });
  return reflectanceToLinear(Array.from(K, (v, k) => toR(v / S[k]))).map((v) => Math.min(1, Math.max(0, v)));
}
