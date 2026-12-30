import { TUBES } from './tubes.js';
import { buildMixes, match, mix } from './mix.js';
import { advise, learn } from './fix.js';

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

onmessage = ({ data }) => {
  // Always answer, so one bad request can't leave the page waiting.
  try { run(data); } catch (e) { console.error(e); postMessage({ id: data.id, out: null }); }
};

function run({ id, job, tubes, colors, spares, seen, parts, color, target }) {
  if (job === 'learn') { postMessage({ id, out: learn(seen, tubes, tubes.find((t) => t.id === 'white')) }); return; }
  if (job === 'fix') {
    // `spares` holds every tube, because the pile may use one that's no longer selected.
    const white = spares.find((t) => t.id === 'white'), pile = Object.entries(parts).map(([k, n]) => ({ tube: spares.find((t) => t.id === k), parts: n }));
    postMessage({ id, out: advise(pile, color, target, tubes, white) }); return;
  }
  if (job === 'expect') {
    const white = tubes.find((t) => t.id === 'white'), ids = Object.keys(parts);
    postMessage({ id, out: mix(ids.map((k) => tubes.find((t) => t.id === k)), Object.values(parts), white) }); return;
  }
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
}
