// Plans the brushstrokes in the background and sends them over one layer at a time.
import { loadPalette, planStrokes } from './strokes.js';

onmessage = ({ data: { rgb, w, h, piles, grays, white } }) => {
  for (const { name, gray, strokes } of planStrokes(rgb, w, h, loadPalette(piles, white), loadPalette(grays, white))) postMessage({ name, gray, strokes });
  postMessage({ done: true });
};
