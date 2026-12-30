import { TUBES } from './tubes.js';
import { buildMixes, match } from './mix.js';

let mixes = null, key = '';

function load(tubes) {
  const now = JSON.stringify(tubes);
  if (now === key) return;
  mixes = buildMixes(tubes, tubes.find((t) => t.id === 'white') || TUBES[0]);
  key = now;
}

onmessage = ({ data: { id, job, tubes, colors, spares } }) => {
  load(tubes);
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
