import { TUBES } from './tubes.js';
import { buildMixes, match } from './mix.js';

// Keeps the last few tube sets, so switching views is instant.
const ready = new Map();

function load(tubes) {
  const key = JSON.stringify(tubes);
  if (!ready.has(key)) {
    if (ready.size > 2) ready.delete(ready.keys().next().value);
    ready.set(key, buildMixes(tubes, tubes.find((t) => t.id === 'white') || TUBES[0]));
  }
  return ready.get(key);
}

onmessage = ({ data: { id, job, tubes, colors, spares } }) => {
  const mixes = load(tubes);
  let out = colors.map((c) => match(mixes, c));
  if (job === 'suggest') {
    // The one extra tube that brings the piles closest overall.
    const now = out;
    out = null;
    for (const extra of spares) {
      const only = buildMixes([...tubes, extra], extra.id === 'white' ? extra : mixes.white, extra.id);
      let gain = 0; const helps = [];
      colors.forEach((c, i) => {
        if (now[i].off < 3) return;
        const d = now[i].off - match(only, c).off;
        if (d > 1) { gain += d; helps.push(i); }
      });
      if (gain > 2 && (!out || gain > out.gain)) out = { tube: extra, gain, helps };
    }
  }
  postMessage({ id, out });
};
