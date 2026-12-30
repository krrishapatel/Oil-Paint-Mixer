// Fixing a pile that came out wrong, and learning the real tubes from it.
import { BANDS, reflectanceToLinear, linearToOklab, linearToLab, deltaE } from './color.js';
import { optics, adjust, solve3, toR } from './mix.js';

const t = BANDS.map((l) => (l - 550) / 150);
const colorOf = (K, S) => reflectanceToLinear(K.map((v, k) => toR(v / S[k]))).map((v) => Math.min(1, Math.max(0, v)));

function blend(list, white) {
  const K = t.map(() => 0), S = t.map(() => 0);
  for (const { tube, parts } of list) {
    const o = optics(tube, white);
    for (let k = 0; k < t.length; k++) { K[k] += parts * o.K[k]; S[k] += parts * o.S[k]; }
  }
  return { K, S };
}

const hueName = (a, b, L) => {
  const hue = ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360;
  const name = [[20, 'pink'], [50, 'red'], [75, 'orange'], [110, 'yellow'], [195, 'green'], [302, 'blue'], [340, 'purple'], [361, 'pink']].find(([h]) => hue < h)[1];
  return name === 'pink' && L < 50 ? 'red' : name;
};

// What a person would say is wrong with the pile.
export function describe(pile, target) {
  const [L1, a1, b1] = linearToLab(pile), [L2, a2, b2] = linearToLab(target);
  const dL = L1 - L2, da = a1 - a2, db = b1 - b2, off = deltaE([L1, a1, b1], [L2, a2, b2]);
  if (off < 2) return 'That’s a match.';
  const says = [], shift = Math.hypot(da, db), size = shift > 2 * Math.abs(dL) || Math.abs(dL) > 2 * shift ? 1 : 2;
  if (shift > 2.5) {
    const c1 = Math.hypot(a1, b1), c2 = Math.hypot(a2, b2);
    // Moving straight toward or away from gray is about strength, not hue.
    const along = c2 > 6 ? (da * a2 + db * b2) / c2 / shift : 0;
    // A pile of a clearly different color is named by its own color. Otherwise, by which way it leans.
    const own = hueName(a1, b1, L1), different = c1 > 10 && (c2 < 6 || (c2 > 10 && own !== hueName(a2, b2, L2)));
    says.push([shift, different ? `too ${own}` : along > 0.85 ? 'too strong' : along < -0.85 && c1 < c2 ? 'too gray' : `too ${hueName(da, db, L1)}`]);
  }
  if (Math.abs(dL) > 1.5) says.push([Math.abs(dL), dL > 0 ? 'too light' : 'too dark']);
  if (!says.length) return 'Very close.';
  const text = says.sort((x, y) => y[0] - x[0]).slice(0, size).map((s) => s[1]).join(' and ');
  return `${off < 5 ? 'A bit' : 'It’s'} ${text}.`;
}

const AMOUNTS = [1 / 100, 1 / 60, 1 / 40, 1 / 25, 1 / 16, 1 / 12, 1 / 8, 1 / 6, 1 / 4, 1 / 3, 1 / 2, 1];
export const amountWords = (f) => (f <= 1 / 40 ? 'a tiny touch of' : f <= 1 / 12 ? 'a touch of' : f <= 1 / 6 ? 'a little' : f <= 1 / 3 ? 'some' : 'a lot of');

// What to add, starting from the color the pile really is.
// Amounts are fractions of the pile, because taking paint out isn't an option.
export function advise(pile, seen, target, tubes, white) {
  const total = pile.reduce((s, x) => s + x.parts, 0), base = blend(pile, white), want = linearToOklab(seen);
  // Bend the pile's absorption until the model agrees with the photo.
  const bent = (p) => base.K.map((v, k) => (v / total) * Math.exp(Math.max(-3, Math.min(3, p[0] + p[1] * t[k] + p[2] * t[k] * t[k]))));
  const S = base.S.map((v) => v / total);
  const K = bent(solve3((p) => [...linearToOklab(colorOf(bent(p), S)).map((v, i) => v - want[i]), ...p.map((v) => v * 0.002)], [0, 0, 0]));
  const goal = linearToLab(target), now = deltaE(linearToLab(seen), goal);
  const opts = tubes.map((tube) => optics(tube, white));
  const attempt = (adds) => {
    const k = K.slice(), s = S.slice(); let amount = 0;
    for (const [i, f] of adds) { amount += f; for (let n = 0; n < t.length; n++) { k[n] += f * opts[i].K[n]; s[n] += f * opts[i].S[n]; } }
    const color = colorOf(k, s), off = deltaE(linearToLab(color), goal);
    // Big additions waste paint, and a second tube has to be worth opening.
    return { adds, color, off, cost: off + 1.5 * amount + (adds.length - 1) * 1.2 };
  };
  let best = { adds: [], color: seen, off: now, cost: now - 0.8 };
  const consider = (adds) => { const a = attempt(adds); if (a.cost < best.cost) best = a; };
  // Under 2 is already a match, so leave it alone.
  if (now >= 2) tubes.forEach((_, i) => { for (const f of AMOUNTS) consider([[i, f]]); });
  if (now >= 2) tubes.forEach((_, i) => { for (let j = i + 1; j < tubes.length; j++) for (const f of AMOUNTS) for (const g of AMOUNTS) if (f + g <= 1) consider([[i, f], [j, g]]); });
  return {
    now, after: best.off, color: best.color,
    adds: best.adds.sort((a, b) => b[1] - a[1]).map(([i, f]) => ({ tube: tubes[i], fraction: f, parts: f * total })),
  };
}

// How far a tube may plausibly be from the starting estimate: strength, then absorption level, tilt and curve.
const PRIOR = [0.6, 1, 0.8, 0.6];
const NOISE = 0.022; // how much to trust one photo, in OKLab

function solve(A, b) {
  const n = b.length, L = A.map((r) => r.slice());
  for (let i = 0; i < n; i++) for (let j = 0; j <= i; j++) {
    let s = L[i][j]; for (let k = 0; k < j; k++) s -= L[i][k] * L[j][k];
    L[i][j] = i === j ? Math.sqrt(Math.max(s, 1e-12)) : s / L[j][j];
  }
  const y = b.slice();
  for (let i = 0; i < n; i++) { for (let k = 0; k < i; k++) y[i] -= L[i][k] * y[k]; y[i] /= L[i][i]; }
  for (let i = n - 1; i >= 0; i--) { for (let k = i + 1; k < n; k++) y[i] -= L[k][i] * y[k]; y[i] /= L[i][i]; }
  return y;
}

// Finds the smallest changes to the tubes that explain every pile seen so far.
// `seen` is a list of { parts: { tubeId: parts }, color }. Returns { tubeId: adjustment }.
export function learn(seen, tubes, white) {
  const by = Object.fromEntries(tubes.map((x) => [x.id, { ...x, learned: undefined }]));
  const piles = seen.filter((o) => Object.keys(o.parts).every((id) => by[id]));
  const ids = [...new Set(piles.flatMap((o) => Object.keys(o.parts)))].filter((id) => id !== 'white');
  if (!ids.length) return {};
  const start = Object.fromEntries(Object.keys(by).map((id) => [id, optics(by[id], white)]));
  const want = piles.map((o) => linearToOklab(o.color)), size = ids.length * 4;
  const predict = (o, x) => {
    const K = t.map(() => 0), S = t.map(() => 0);
    for (const [id, parts] of Object.entries(o.parts)) {
      const at = ids.indexOf(id), m = at < 0 ? start[id] : adjust(start[id], x.slice(at * 4, at * 4 + 4));
      for (let k = 0; k < t.length; k++) { K[k] += parts * m.K[k]; S[k] += parts * m.S[k]; }
    }
    return linearToOklab(colorOf(K, S));
  };
  let x = new Array(size).fill(0);
  for (let round = 0; round < 8; round++) {
    const A = x.map((_, i) => x.map((_, j) => (i === j ? 1 / PRIOR[i % 4] ** 2 : 0))), g = x.map((v, i) => -v / PRIOR[i % 4] ** 2);
    piles.forEach((o, n) => {
      const p = predict(o, x), r = p.map((v, i) => want[n][i] - v), d = Math.hypot(...r) / NOISE;
      const w = (d > 2.5 ? 2.5 / d : 1) / NOISE ** 2; // one bad photo shouldn't undo the good ones
      const own = ids.flatMap((id, i) => (o.parts[id] ? [0, 1, 2, 3].map((k) => i * 4 + k) : []));
      const J = own.map((i) => { const y = x.slice(); y[i] += 1e-4; return predict(o, y).map((v, k) => (v - p[k]) / 1e-4); });
      own.forEach((i, a) => {
        g[i] += w * J[a].reduce((s, v, k) => s + v * r[k], 0);
        own.forEach((j, b) => { A[i][j] += w * J[a].reduce((s, v, k) => s + v * J[b][k], 0); });
      });
    });
    const step = solve(A, g), big = Math.max(...step.map(Math.abs));
    x = x.map((v, i) => v + step[i] * Math.min(1, 0.6 / big));
    if (big < 1e-3) break;
  }
  return Object.fromEntries(ids.map((id, i) => [id, x.slice(i * 4, i * 4 + 4).map((v) => +v.toFixed(4))]));
}
