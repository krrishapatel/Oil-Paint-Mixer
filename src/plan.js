// Turns the piles into an order to paint in, and how much paint to squeeze out.
import { linearToLab } from './color.js';

export const THICKNESS = { thin: 0.1, medium: 0.25, thick: 0.8 }; // millimeters
const SPARE = 1.3; // some always stays on the palette and brushes

// Dark to light, big areas before small ones, and small accents last.
export function paintOrder(areas) {
  const piles = areas.map((a, i) => ({ i, share: a.share, L: linearToLab(a.color)[0] }));
  const steps = [['Darks', []], ['Middle tones', []], ['Lights', []], ['Small accents', []]];
  for (const p of piles) steps[piles.length > 4 && p.share < 0.03 ? 3 : p.L < 35 ? 0 : p.L < 65 ? 1 : 2][1].push(p);
  return steps.filter(([, list]) => list.length).map(([name, list]) => ({ name, piles: list.sort((a, b) => b.share - a.share).map((p) => p.i) }));
}

// Milliliters for each pile and each tube. Canvas size is in centimeters.
export function paintAmounts(areas, results, width, height, thickness) {
  const total = width * height * (THICKNESS[thickness] / 10) * SPARE, tubes = new Map();
  const piles = areas.map((a, i) => {
    const ml = total * a.share, parts = results[i].list.reduce((s, x) => s + x.parts, 0);
    for (const x of results[i].list) {
      const t = tubes.get(x.tube.id) || { tube: x.tube, ml: 0 };
      t.ml += (ml * x.parts) / parts; tubes.set(x.tube.id, t);
    }
    return ml;
  });
  return { total, piles, tubes: [...tubes.values()].sort((a, b) => b.ml - a.ml) };
}
