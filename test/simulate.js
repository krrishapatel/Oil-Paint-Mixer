// Simulated painters: tubes that differ from the built-in estimates, uneven measuring, colored room light
// and a noisy camera. The app only ever sees the photos.
import { BANDS, reflectanceToLinear, hexToLinear, linearToHex, linearToLab, linearToOklab, oklabToLinear, toGamma, deltaE } from '../src/color.js';
import { TUBES, STARTER } from '../src/tubes.js';
import { optics, buildMixes, match, toR } from '../src/mix.js';
import { advise, learn } from '../src/fix.js';
import { readPaint } from '../src/photo.js';

const painters = +process.argv[2] || 20, piles = 12;
const base = +process.argv[3] || 90001, swatches = process.argv[4] === 'swatches';
let seed = base;
const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
const normal = () => Math.sqrt(-2 * Math.log(rnd() + 1e-12)) * Math.cos(2 * Math.PI * rnd());
const t = BANDS.map((l) => (l - 550) / 150);
const starter = STARTER.map((id) => TUBES.find((x) => x.id === id)), white = starter[0];
const start = buildMixes(starter, white);
const middle = (a) => a.slice().sort((x, y) => x - y)[a.length >> 1];

function realTubes() {
  // About as far off as the built-in colors were from measured tubes: a middle difference near 9.
  const nudge = (hex, much) => linearToHex(oklabToLinear(linearToOklab(hexToLinear(hex)).map((v, i) => v + normal() * much * (i ? 0.035 : 0.07))).map((v) => Math.min(1, Math.max(0.001, v))));
  // Real titanium white is a little darker than the app assumes.
  const dimmer = linearToHex(oklabToLinear(linearToOklab(hexToLinear(white.mass)).map((v, i) => v + (i ? normal() * 0.004 : -0.03 + normal() * 0.012))));
  const out = {};
  for (const x of starter) {
    const o = optics(x.tint ? { ...x, mass: nudge(x.mass, 1), tint: nudge(x.tint, 0.5) } : { ...x, mass: dimmer }, white);
    const strength = x.id === 'white' ? 1 : Math.exp(normal() * 0.4), at = rnd() * 2 - 1, bump = x.id === 'white' ? 0 : normal() * 0.25;
    out[x.id] = { K: o.K.map((v, k) => v * strength * Math.exp(bump * Math.exp(-(((t[k] - at) / 0.3) ** 2)))), S: o.S.map((v) => v * strength) };
  }
  return out;
}
// Real paint also reflects at its surface (Saunderson), which the app's model leaves out.
function realColor(real, parts) {
  const K = t.map(() => 0), S = t.map(() => 0);
  for (const [id, p] of Object.entries(parts)) t.forEach((_, k) => { K[k] += p * real[id].K[k]; S[k] += p * real[id].S[k]; });
  const surface = (r) => 0.01 + (0.99 * 0.96 * r) / (1 - 0.04 * r);
  return reflectanceToLinear(K.map((v, k) => surface(toR(v / S[k])))).map((v) => Math.min(1, Math.max(0, v)));
}
function photo(color, whiteColor) {
  const light = [0, 1, 2].map(() => 0.65 * Math.exp(normal() * 0.15));
  // Each color channel of a camera picks up a little of the others.
  const shoot = (c) => c.map((v, i) => 0.95 * v + 0.025 * (c[(i + 1) % 3] + c[(i + 2) % 3])).map((v, i) => Math.round(255 * toGamma(v * light[i] * (1 + normal() * 0.015))));
  return readPaint({ rgb: shoot(whiteColor), spread: 0 }, { rgb: shoot(color), spread: 0 });
}
const sloppy = (parts) => Object.fromEntries(Object.entries(parts).map(([id, p]) => [id, p * Math.exp(normal() * 0.1)]));
const off = (a, b) => deltaE(linearToLab(a), linearToLab(b));

const tubeOff = [], steps = [[], [], []], early = [], late = [], plain = [];
let unreadable = 0;
for (let n = 0; n < painters; n++) {
  seed = base + n * 7919;
  const real = realTubes();
  for (const x of starter.slice(1)) tubeOff.push(off(realColor(real, { [x.id]: 1 }), hexToLinear(x.mass)));
  const whiteColor = realColor(real, { white: 1 }), seen = [];
  // Optionally the painter first photographs every tube, straight and with 4 parts white.
  if (swatches) for (const x of starter.slice(1)) for (const parts of [{ [x.id]: 1 }, { [x.id]: 1, white: 4 }]) {
    const read = photo(realColor(real, sloppy(parts)), whiteColor);
    if (!read.problem) seen.push({ parts, color: read.color });
  }
  for (let j = 0; j < piles; j++) {
    seed = base + n * 7919 + (j + 1) * 104729;
    const tubes = starter.map((x) => x), learned = learn(seen, tubes, white);
    const mine = tubes.map((x) => ({ ...x, learned: learned[x.id] }));
    // A color these real tubes can make.
    const ids = STARTER.slice(1).sort(() => rnd() - 0.5).slice(0, 2 + (rnd() < 0.5));
    const target = realColor(real, { white: rnd() * 8, ...Object.fromEntries(ids.map((id) => [id, 0.3 + rnd() * 3])) });
    const recipe = match(seen.length ? buildMixes(mine, white) : start, target).list;
    let asked = Object.fromEntries(recipe.map((x) => [x.tube.id, x.parts])), actual = sloppy(asked);
    const first = off(realColor(real, actual), target);
    (j < 3 ? early : j >= piles - 3 ? late : []).push(first);
    if (j >= piles - 3) { const p = match(start, target).list; plain.push(off(realColor(real, sloppy(Object.fromEntries(p.map((x) => [x.tube.id, x.parts])))), target)); }
    steps[0].push(first);
    for (let fix = 1; fix < 3; fix++) {
      const read = photo(realColor(real, actual), whiteColor);
      if (read.problem) { unreadable++; steps[fix].push(off(realColor(real, actual), target)); continue; }
      seen.push({ parts: asked, color: read.color });
      const now = learn(seen, tubes, white), tubesNow = tubes.map((x) => ({ ...x, learned: now[x.id] }));
      const pile = Object.entries(asked).map(([id, parts]) => ({ tube: tubesNow.find((x) => x.id === id), parts }));
      const total = Object.values(actual).reduce((a, b) => a + b, 0), adds = advise(pile, read.color, target, tubesNow, white).adds;
      asked = { ...asked }; actual = { ...actual };
      for (const { tube, parts, fraction } of adds) {
        asked[tube.id] = (asked[tube.id] || 0) + parts;
        actual[tube.id] = (actual[tube.id] || 0) + total * fraction * Math.exp(normal() * 0.1);
      }
      steps[fix].push(off(realColor(real, actual), target));
    }
  }
}
const show = (a) => `${middle(a).toFixed(1)} (within 5: ${Math.round((100 * a.filter((v) => v < 5).length) / a.length)}%)`;
console.log(`${painters} simulated painters, ${piles} piles each. Middle color difference (CIEDE2000), lower is better.`);
console.log(`Their tubes differ from the built-in colors by ${middle(tubeOff).toFixed(1)}.`);
console.log(`As first mixed:  ${show(steps[0])}\nAfter one fix:   ${show(steps[1])}\nAfter two fixes: ${show(steps[2])}`);
console.log(`First try, piles 1-3: ${show(early)}\nFirst try, piles ${piles - 2}-${piles}: ${show(late)}\nSame piles without learning: ${show(plain)}`);
if (unreadable) console.log(`${unreadable} photos were rejected`);
