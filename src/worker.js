import { TUBES } from './tubes.js';
import { buildMixes, match } from './mix.js';

let mixes = null, key = '';

function load(tubes) {
  const now = JSON.stringify(tubes);
  if (now === key) return;
  mixes = buildMixes(tubes, tubes.find((t) => t.id === 'white') || TUBES[0]);
  key = now;
}

onmessage = ({ data: { id, tubes, colors } }) => {
  load(tubes);
  const out = colors.map((c) => match(mixes, c));
  postMessage({ id, out });
};
