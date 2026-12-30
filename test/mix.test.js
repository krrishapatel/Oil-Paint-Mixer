import test from 'node:test';
import assert from 'node:assert/strict';
import { TUBES, STARTER } from '../src/tubes.js';
import { mix, buildMixes, match } from '../src/mix.js';
import { hexToLinear, linearToLab, linearToHex, toGamma, deltaE } from '../src/color.js';
import { findAreas } from '../src/areas.js';
import { advise, describe, learn } from '../src/fix.js';
import { sample, readPaint } from '../src/photo.js';
import { paintOrder, paintAmounts } from '../src/plan.js';

const by = Object.fromEntries(TUBES.map((x) => [x.id, x])), white = by.white;
const lab = (o) => linearToLab(mix(Object.keys(o).map((k) => by[k]), Object.values(o), white));
const hexLab = (h) => linearToLab(hexToLinear(h));

test('CIEDE2000 matches published test pairs', () => {
  for (const [a, b, want] of [
    [[50, 2.6772, -79.7751], [50, 0, -82.7485], 2.0425], [[50, 2.5, 0], [73, 25, -18], 27.1492],
    [[60.2574, -34.0099, 36.2677], [60.4626, -34.1751, 39.4387], 1.2644], [[2.0776, 0.0795, -1.135], [0.9033, -0.0636, -0.5514], 0.9082],
  ]) assert.ok(Math.abs(deltaE(a, b) - want) < 1e-3, `${deltaE(a, b)} vs ${want}`);
});
test('every tube reproduces both of its swatches', () => {
  for (const x of TUBES) {
    assert.ok(deltaE(lab({ [x.id]: 1 }), hexLab(x.mass)) < 1.5, `${x.name} straight: ${deltaE(lab({ [x.id]: 1 }), hexLab(x.mass)).toFixed(2)}`);
    if (x.tint) assert.ok(deltaE(lab({ [x.id]: 1, white: 4 }), hexLab(x.tint)) < 2.5, `${x.name} tint: ${deltaE(lab({ [x.id]: 1, white: 4 }), hexLab(x.tint)).toFixed(2)}`);
  }
});
test('mixes behave like paint, not light', () => {
  const [, a1] = lab({ ultramarine: 1, lemon: 6 }); assert.ok(a1 < -5, `blue and yellow make green, a=${a1}`);
  const [, a2, b2] = lab({ 'ivory-black': 1, 'cad-yellow': 6 }); assert.ok(a2 < 4 && b2 > 8, `black and yellow make olive ${a2} ${b2}`);
  const [L3, a3, b3] = lab({ ultramarine: 1, 'burnt-sienna': 1 }); assert.ok(L3 < 35 && Math.hypot(a3, b3) < 18, `ultramarine and burnt sienna make a dark neutral ${L3} ${a3} ${b3}`);
  let last = 0; for (const w of [0, 1, 4, 16, 64]) { const [L] = lab({ cobalt: 1, white: w }); assert.ok(L > last); last = L; }
});
test('finds a hidden mix again', () => {
  const tubes = STARTER.map((i) => by[i]), m = buildMixes(tubes, white);
  for (const o of [{ white: 4, ochre: 2, 'cad-red': 1 }, { 'burnt-umber': 3, ultramarine: 2 }, { white: 9, ultramarine: 1, 'burnt-sienna': 1 }, { ochre: 7, 'ivory-black': 2, white: 5 }]) {
    const got = match(m, mix(Object.keys(o).map((k) => by[k]), Object.values(o), white));
    assert.ok(got.off < 2, `${JSON.stringify(o)} off ${got.off.toFixed(2)}: ${got.list.map((x) => x.parts + ' ' + x.tube.name)}`);
  }
});
test('says when the tubes cannot reach a color', () => {
  const got = match(buildMixes(['white', 'ochre', 'ivory-black'].map((i) => by[i]), white), hexToLinear('#1040e0'));
  assert.ok(got.off > 20);
});
test('can try white as the missing tube', () => {
  const tubes = ['white', 'ultramarine', 'ochre'].map((i) => by[i]), m = buildMixes(tubes, white, 'white');
  assert.ok(m.recipe.length > 0 && m.recipe.every((r) => r[2] > 0));
  assert.ok(match(m, hexToLinear('#a8b4d8')).off < match(buildMixes(tubes.slice(1), white), hexToLinear('#a8b4d8')).off);
});
test('gets as close as it can to colors out of reach', () => {
  assert.ok(match(buildMixes(STARTER.map((i) => by[i]), white), hexToLinear('#f0f0ff')).off < 9.5);
});
test('splits a picture into its colors and ignores specks', () => {
  const w = 60, h = 40, px = new Uint8ClampedArray(w * h * 4), c = [[200, 40, 30], [30, 60, 160], [230, 220, 200]];
  for (let i = 0; i < w * h; i++) px.set([...c[Math.floor((i % w) / 20)], 255], i * 4);
  px.set([0, 255, 0, 255], (10 * w + 10) * 4);
  const r = findAreas(px, w, h, 3);
  assert.equal(r.areas.length, 3);
  assert.equal(r.map[10 * w + 10], r.map[10 * w + 5]);
  for (const a of r.areas) assert.ok(Math.abs(a.share - 1 / 3) < 0.01);
  assert.deepEqual(r.areas.map((a) => r.map[a.spot[1] * w + a.spot[0]]), [0, 1, 2]);
});

test('reads the same paint color under any light', () => {
  const paint = [0.3, 0.12, 0.05], dab = [0.921, 0.905, 0.855];
  for (const light of [[0.7, 0.7, 0.7], [0.8, 0.6, 0.35], [0.45, 0.6, 0.8]]) {
    const shoot = (c) => ({ rgb: c.map((v, i) => 255 * toGamma(v * light[i])), spread: 0 });
    readPaint(shoot(dab), shoot(paint)).color.forEach((v, i) => assert.ok(Math.abs(v - paint[i]) < 1e-6));
  }
});

test('refuses photos it can’t measure', () => {
  const paint = { rgb: [100, 80, 60], spread: 2 };
  assert.match(readPaint({ rgb: [255, 255, 255], spread: 0 }, paint).problem, /too bright/);
  assert.match(readPaint({ rgb: [40, 40, 40], spread: 0 }, paint).problem, /too dark/);
  assert.match(readPaint({ rgb: [220, 220, 220], spread: 0 }, { ...paint, spread: 40 }).problem, /more than one color/);
});

test('ignores shiny highlights in a photo', () => {
  const data = new Uint8ClampedArray(20 * 20 * 4);
  for (let i = 0; i < 400; i++) data.set(i % 5 ? [120, 60, 30, 255] : [255, 255, 255, 255], i * 4);
  assert.deepEqual(sample({ data, width: 20, height: 20 }, 10, 10, 8).rgb, [120, 60, 30]);
});

test('the suggested fix moves a pile closer', () => {
  const tubes = ['white', 'cad-yellow', 'ultramarine', 'burnt-sienna'].map((id) => by[id]);
  const pile = [{ tube: by.white, parts: 4 }, { tube: by.ultramarine, parts: 2 }];
  const seen = mix(pile.map((p) => p.tube), [4, 2], white), target = mix([...pile.map((p) => p.tube), by['burnt-sienna']], [4, 2, 1], white);
  const { now, after, adds } = advise(pile, seen, target, tubes, white);
  assert.ok(now > 5 && after < 2, `${now} to ${after}`);
  assert.ok(adds.some((a) => a.tube.id === 'burnt-sienna'));
  assert.match(describe(seen, target), /too (blue|strong|purple)/);
});

test('names what is wrong the way a person would', () => {
  const say = (pile, want) => describe(hexToLinear(pile), hexToLinear(want));
  assert.match(say('#ff8800', '#ffcc00'), /too orange/);
  assert.match(say('#204080', '#d0b030'), /too blue/);
  assert.match(say('#5e1624', '#1e1b19'), /too red/);
  assert.match(say('#8a8a80', '#b0a060'), /too gray|too dark/);
  assert.match(say('#c0b0a0', '#c0b0a0'), /match/);
});

test('leaves a matching pile alone', () => {
  const pile = [{ tube: by.white, parts: 4 }, { tube: by.ochre, parts: 1 }], seen = mix(pile.map((p) => p.tube), [4, 1], white);
  assert.deepEqual(advise(pile, seen, seen.map((v) => v * 1.01), TUBES, white).adds, []);
});

test('learns a tube that is stronger than expected', () => {
  const tubes = TUBES, strong = { ...by.ultramarine, learned: [0.7, 0, 0, 0] };
  const seen = [1, 3, 8].map((w) => ({ parts: { ultramarine: 1, white: w }, color: mix([strong, white], [1, w], white) }));
  const { ultramarine } = learn(seen, tubes, white), mine = { ...by.ultramarine, learned: ultramarine };
  const gap = (tube) => deltaE(linearToLab(mix([tube, white], [1, 5], white)), linearToLab(mix([strong, white], [1, 5], white)));
  assert.ok(gap(mine) < gap(by.ultramarine) / 3);
  assert.deepEqual(learn([], tubes, white), {});
});

test('plans the order and the amount of paint', () => {
  const areas = [{ color: [0.01, 0.01, 0.01], share: 0.5 }, { color: [0.8, 0.8, 0.8], share: 0.5 }];
  assert.deepEqual(paintOrder(areas).map((s) => s.name), ['Darks', 'Lights']);
  const black = by['ivory-black'];
  const { total, tubes } = paintAmounts(areas, [{ list: [{ tube: black, parts: 1 }] }, { list: [{ tube: white, parts: 3 }, { tube: black, parts: 1 }] }], 40, 50, 'medium');
  assert.ok(Math.abs(total - 65) < 1e-9);
  assert.ok(Math.abs(tubes.reduce((s, x) => s + x.ml, 0) - total) < 1e-9);
  assert.equal(tubes[0].tube.id, 'ivory-black');
});
