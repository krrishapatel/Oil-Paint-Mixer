import test from 'node:test';
import assert from 'node:assert/strict';
import { TUBES } from '../src/tubes.js';
import { hexToLinear, linearToLab, deltaE } from '../src/color.js';
import { PaintCanvas, loadPaint, over } from '../src/canvas.js';
import { loadPalette, planStrokes, LAYERS } from '../src/strokes.js';

const tube = (id) => TUBES.find((t) => t.id === id), white = TUBES[0];
const one = (id) => [{ tube: tube(id), parts: 1 }];
const piles = [one('ivory-black'), one('burnt-sienna'), [{ tube: white, parts: 4 }, { tube: tube('ultramarine'), parts: 1 }], one(white.id)];
const grays = [one('ivory-black'), [{ tube: white, parts: 4 }, { tube: tube('ivory-black'), parts: 1 }], one(white.id)];
const off = (a, b) => deltaE(linearToLab(a), linearToLab(b));

// Left half dark, right half light blue.
const w = 120, h = 80, dark = hexToLinear('#2a2522'), light = hexToLinear('#b9c4dc'), scene = new Float32Array(w * h * 3);
for (let i = 0; i < w * h; i++) scene.set(i % w < w / 2 ? dark : light, i * 3);

test('no paint leaves the color underneath, and thick paint covers it', () => {
  const black = loadPaint(one('ivory-black'), white), under = [0.8, 0.5, 0.2];
  assert.ok(off(over(black, 0, under), under) < 0.5);
  assert.ok(off(over(black, 2, [0.9, 0.9, 0.9]), black.color) < 3);
});

test('thin paint lands between the paint and what is under it, and thicker paint covers more', () => {
  const p = loadPaint(one('burnt-sienna'), white), under = [0.9, 0.9, 0.9];
  const away = [0.1, 0.3, 0.8, 1.6].map((t) => off(over(p, t, under), p.color));
  for (let i = 1; i < away.length; i++) assert.ok(away[i] < away[i - 1], `${away}`);
});

test('a stroke only changes the rectangle it reports', () => {
  const c = new PaintCanvas(60, 60), before = c.rgb.slice(), box = c.lay({ points: [20, 20, 35, 30], r: 5, load: 1, seed: 7 }, loadPaint(one('ivory-black'), white));
  let changed = 0;
  for (let y = 0; y < 60; y++) for (let x = 0; x < 60; x++) {
    const i = (y * 60 + x) * 3; if (c.rgb[i] === before[i]) continue;
    changed++; assert.ok(x >= box[0] && x <= box[2] && y >= box[1] && y <= box[3]);
  }
  assert.ok(changed > 100);
});

test('strokes off the canvas and single dabs are safe', () => {
  const c = new PaintCanvas(20, 20), p = loadPaint(one('ivory-black'), white);
  assert.equal(c.lay({ points: [-90, -90, -80, -80], r: 4, load: 1, seed: 1 }, p), null);
  assert.ok(c.lay({ points: [10, 10], r: 4, load: 1, seed: 1 }, p));
  assert.ok(c.rgb.every(Number.isFinite));
});

test('the finished painting looks like the picture', () => {
  let canvas; const layers = [];
  for (const l of planStrokes(scene, w, h, loadPalette(piles, white), loadPalette(grays, white))) { canvas = l.canvas; layers.push(l.name); }
  assert.deepEqual(layers, LAYERS.map((l) => l.name));
  const at = (x, y) => [...canvas.rgb.subarray((y * w + x) * 3, (y * w + x) * 3 + 3)];
  assert.ok(off(at(20, 40), dark) < 8, 'dark side'); assert.ok(off(at(100, 40), light) < 8, 'light side');
});

test('playing the strokes back gives the same painting every time', () => {
  const pal = loadPalette(piles, white), gray = loadPalette(grays, white), again = new PaintCanvas(w, h); let canvas;
  for (const l of planStrokes(scene, w, h, pal, gray)) { canvas = l.canvas; for (const s of structuredClone(l.strokes)) again.lay(s, (l.gray ? gray : pal)[s.paint]); }
  assert.deepEqual(again.rgb, canvas.rgb);
});

test('a saved canvas comes back the same, to the eye', () => {
  const c = new PaintCanvas(40, 40), p = loadPaint(one('burnt-sienna'), white);
  c.lay({ points: [10, 10, 30, 30], r: 8, load: 1, seed: 3 }, p);
  const before = c.rgb.slice(), high = c.height.slice(), copy = c.save();
  c.lay({ points: [30, 10, 10, 30], r: 9, load: 1, seed: 4 }, loadPaint(one('ivory-black'), white)); c.restore(copy);
  assert.deepEqual(c.height, high);
  assert.ok(c.rgb.every((v, i) => Math.abs(v - before[i]) < 1e-4));
});

test('one pile and a tiny picture still work', () => {
  const tiny = new Float32Array(8 * 8 * 3).fill(0.4);
  for (const l of planStrokes(tiny, 8, 8, loadPalette([one(white.id)], white), loadPalette([one(white.id)], white))) assert.ok(l.canvas.rgb.every(Number.isFinite));
});
