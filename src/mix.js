// Paint mixing with Kubelka-Munk theory: every paint absorbs (K) and scatters (S) light, both add up
// in proportion when paints mix, and K/S decides the color you see.
import { BANDS, TO_RGB, reflectanceToLinear, hexToLinear, linearToOklab, linearToLab, deltaE } from './color.js';

const N = BANDS.length;
const t = BANDS.map((l) => (l - 550) / 150);
export const toKS = (R) => { R = Math.min(0.995, Math.max(0.003, R)); return (1 - R) ** 2 / (2 * R); };
export const toR = (ks) => 1 + ks - Math.sqrt(ks * ks + 2 * ks);

// Small damped least-squares solver for three unknowns.
export function solve3(residual, x) {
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

// What photos have taught us about a tube: how strong it is, then how its absorption leans across the spectrum.
export const adjust = ({ K, S }, p) => (p ? {
  K: K.map((v, k) => v * Math.exp(p[0] + p[1] + p[2] * t[k] + p[3] * t[k] * t[k])),
  S: S.map((v) => v * Math.exp(p[0])),
} : { K, S });

const cache = new Map();
// K and S for a tube, from its two swatches. White scatters 1 per part, and everything else is relative to it.
export function optics(tube, white) {
  const key = `${tube.mass}|${tube.tint}|${white.mass}|${tube.learned || ''}`;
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
  const out = adjust({ K: ks.map((v, k) => v * S[k]), S }, tube.learned);
  cache.set(key, out);
  return out;
}

export const mix = (tubes, parts, white) => blend(tubes.map((tube, i) => (parts[i] ? optics(tube, white) : null)), parts);

const sumK = new Float64Array(N), sumS = new Float64Array(N);
// The same, for paints whose K and S are already looked up.
function blend(paints, parts) {
  sumK.fill(0); sumS.fill(0);
  for (let i = 0; i < paints.length; i++) {
    const p = parts[i];
    if (!p) continue;
    const { K, S } = paints[i];
    for (let k = 0; k < N; k++) { sumK[k] += p * K[k]; sumS[k] += p * S[k]; }
  }
  let r = 0, g = 0, b = 0;
  for (let k = 0; k < N; k++) {
    const R = toR(sumK[k] / sumS[k]);
    r += TO_RGB[0][k] * R; g += TO_RGB[1][k] * R; b += TO_RGB[2][k] * R;
  }
  return [Math.min(1, Math.max(0, r)), Math.min(1, Math.max(0, g)), Math.min(1, Math.max(0, b))];
}

const COLOR_PARTS = [1, 2, 3, 5, 8];
const WHITE_PARTS = [0, 1, 2, 4, 8, 16, 32];

// Every simple mix of up to three colors plus white, with its predicted color.
// `must` limits it to mixes that use one given tube.
export function buildMixes(tubes, white, must = null) {
  const colors = tubes.filter((x) => x.id !== 'white');
  const hasWhite = tubes.some((x) => x.id === 'white');
  const opt = colors.map((c) => optics(c, white)), w = optics({ mass: white.mass, tint: null }, white);
  const lab = [], recipe = [];
  const K = new Float64Array(N), S = new Float64Array(N);
  const add = (ids, parts) => {
    if (must && must !== 'white' && !ids.some((i) => colors[i].id === must)) return;
    K.fill(0); S.fill(0);
    ids.forEach((i, n) => { const o = opt[i], p = parts[n]; for (let k = 0; k < N; k++) { K[k] += p * o.K[k]; S[k] += p * o.S[k]; } });
    for (const wp of hasWhite ? WHITE_PARTS : [0]) {
      if (!wp && (!ids.length || must === 'white')) continue;
      let r = 0, g = 0, b = 0;
      for (let k = 0; k < N; k++) {
        const q = (K[k] + wp * w.K[k]) / (S[k] + wp), R = 1 + q - Math.sqrt(q * q + 2 * q);
        r += TO_RGB[0][k] * R; g += TO_RGB[1][k] * R; b += TO_RGB[2][k] * R;
      }
      lab.push(...linearToOklab([Math.max(0, r), Math.max(0, g), Math.max(0, b)]));
      recipe.push([ids, parts, wp]);
      if (!ids.length) break;
    }
  };
  if (!must || must === 'white') add([], []);
  const n = colors.length;
  // Big collections start from a coarser list; match() fine-tunes the parts afterwards.
  const three = n <= 10 ? COLOR_PARTS : n <= 16 ? [1, 2, 5] : [1, 3];
  for (let a = 0; a < n; a++) {
    add([a], [1]);
    for (let b = a + 1; b < n; b++) {
      for (const p of COLOR_PARTS) for (const q of COLOR_PARTS) {
        if (p === q && p > 1) continue;
        add([a, b], [p, q]);
      }
      for (let c = b + 1; c < n; c++) for (const p of three) for (const q of three) for (const r of three) {
        if (p === q && q === r && p > 1) continue;
        add([a, b, c], [p, q, r]);
      }
    }
  }
  return { colors, white, lab: new Float32Array(lab), recipe };
}

const gcd = (a, b) => (b ? gcd(b, a % b) : a);

// Best recipe for a color. Every extra tube has to earn its place by getting visibly closer.
export function match(mixes, linear) {
  const [L, A, B] = linearToOklab(linear), target = linearToLab(linear), { lab, recipe, colors, white } = mixes;
  const best = [];
  for (let i = 0, j = 0; i < recipe.length; i++, j += 3) {
    const d = (lab[j] - L) ** 2 + (lab[j + 1] - A) ** 2 + (lab[j + 2] - B) ** 2;
    if (best.length < 60 || d < best[best.length - 1].d) {
      let at = best.length;
      while (at > 0 && best[at - 1].d > d) at--;
      best.splice(at, 0, { i, d });
      if (best.length > 60) best.pop();
    }
  }
  const all = [white, ...colors], paints = all.map((tube) => optics(tube, white));
  const score = (parts) => {
    const color = blend(paints, parts), off = deltaE(target, linearToLab(color));
    const used = parts.filter(Boolean).length, total = parts.reduce((a, b) => a + b, 0);
    // When the color is out of reach, getting close matters more than keeping it simple.
    const simple = Math.min(1, 5 / off) ** 2;
    return { parts, color, off, cost: off + simple * (0.5 * used + 0.06 * total) };
  };
  let top = null;
  const seen = new Set();
  for (const { i } of best) {
    const parts = all.map(() => 0);
    parts[0] = recipe[i][2];
    recipe[i][0].forEach((id, n) => { parts[id + 1] = recipe[i][1][n]; });
    let now = score(parts);
    for (let step = 0; step < 12; step++) {
      let next = null;
      now.parts.forEach((p, k) => {
        if (!p) return;
        for (const d of [-1, 1]) {
          const q = now.parts.slice(); q[k] += d;
          const id = q.join();
          if (!q.some(Boolean) || seen.has(id)) continue;
          seen.add(id);
          const s = score(q);
          if (s.cost < (next || now).cost) next = s;
        }
      });
      if (!next) break;
      now = next;
    }
    if (!top || now.cost < top.cost) top = now;
  }
  const g = top.parts.reduce(gcd);
  const list = all.map((tube, k) => ({ tube, parts: top.parts[k] / g })).filter((x) => x.parts).sort((a, b) => b.parts - a.parts);
  return { list, color: top.color, off: top.off };
}
