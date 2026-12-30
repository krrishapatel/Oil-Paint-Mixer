// Reads paint colors from a photo, using something white in the same light to cancel the room's lighting.
import { toLinear } from './color.js';

// How much light each white reflects, as linear RGB.
export const WHITES = { paint: [0.921, 0.905, 0.855], paper: [0.85, 0.85, 0.85] };

const middle = (a) => { a.sort((x, y) => x - y); return a[a.length >> 1]; };

// The typical color in a circle. A median ignores the shiny highlights on wet paint.
export function sample({ data, width, height }, x, y, r) {
  const c = [[], [], []];
  for (let j = Math.max(0, y - r); j <= Math.min(height - 1, y + r); j++) {
    for (let i = Math.max(0, x - r); i <= Math.min(width - 1, x + r); i++) {
      if ((i - x) ** 2 + (j - y) ** 2 > r * r) continue;
      const k = (j * width + i) * 4;
      for (let n = 0; n < 3; n++) c[n].push(data[k + n]);
    }
  }
  const rgb = c.map((v) => middle(v.slice()));
  const spread = Math.max(...c.map((v, n) => middle(v.map((q) => Math.abs(q - rgb[n])))));
  return { rgb, spread };
}

// Returns the paint's color as if lit by plain daylight, or what's wrong with the photo.
export function readPaint(white, paint, reflects = WHITES.paint) {
  if (Math.max(...white.rgb) >= 251) return { problem: 'The white is too bright to measure. Take the photo again a little darker.' };
  if (Math.min(...white.rgb) < 70) return { problem: 'The white looks too dark. Tap the white itself, or take the photo in better light.' };
  if (paint.spread > 14) return { problem: 'That spot has more than one color in it. Tap a flatter part of the pile.' };
  const w = white.rgb.map((v) => toLinear(v / 255)), p = paint.rgb.map((v) => toLinear(v / 255));
  const color = p.map((v, i) => (v / w[i]) * reflects[i]);
  if (Math.max(...color) > 1.1) return { problem: 'The paint came out brighter than the white. Check that you tapped the white first.' };
  return { color: color.map((v) => Math.min(1, v)) };
}
