import { TUBES, STARTER } from './tubes.js';
import { findAreas } from './areas.js';
import { linearToHex, toLinear, toGamma } from './color.js';

const LINEAR = Float64Array.from({ length: 256 }, (_, i) => toLinear(i / 255));
const $ = (id) => document.getElementById(id);
const store = {
  get(k, d) { try { return JSON.parse(localStorage.getItem('paint:' + k)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem('paint:' + k, JSON.stringify(v)); } catch {} },
};

let own = new Set(store.get('own', STARTER));
let tuned = store.get('tuned', {});
let view = 'photo', picture = null, areas = null, results = [], grays = [], hover = -1, pinned = -1, spot = null;
const tube = (t) => ({ ...t, ...tuned[t.id] });
const owned = () => TUBES.filter((t) => own.has(t.id)).map(tube);

// The search runs in a worker so the page never freezes.
const worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
const waiting = new Map();
let jobs = 0;
worker.onmessage = ({ data }) => { waiting.get(data.id)?.(data.out); waiting.delete(data.id); };
worker.onerror = () => { $('status').textContent = 'The mixer stopped working. Reload the page.'; };
const ask = (job, colors, spares, tubes = owned()) => new Promise((done) => {
  const id = ++jobs; waiting.set(id, done); worker.postMessage({ id, job, tubes, colors, spares });
});

// A gray underpainting needs only black and white.
const grayTubes = () => {
  const black = own.has('mars-black') && !own.has('ivory-black') ? 'mars-black' : 'ivory-black';
  return TUBES.filter((t) => t.id === 'white' || t.id === black).map(tube);
};
const gray = (c) => { const y = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; return [y, y, y]; };

const canvas = $('view'), ctx = canvas.getContext('2d');

function draw() {
  if (!picture) return;
  const { width: W, height: H } = canvas;
  if (view === 'photo' || !areas) ctx.drawImage(picture, 0, 0, W, H);
  else if (view === 'values') {
    // Grays with the same lightness as each color, for planning an underpainting.
    ctx.drawImage(picture, 0, 0, W, H);
    const px = ctx.getImageData(0, 0, W, H), d = px.data;
    for (let i = 0; i < d.length; i += 4) {
      const y = 0.2126 * LINEAR[d[i]] + 0.7152 * LINEAR[d[i + 1]] + 0.0722 * LINEAR[d[i + 2]];
      d[i] = d[i + 1] = d[i + 2] = Math.round(toGamma(y) * 255);
    }
    ctx.putImageData(px, 0, 0);
  }
  else {
    const px = new ImageData(areas.w, areas.h);
    const colors = areas.areas.map((a, i) => (view === 'mixed' && results[i] ? results[i].color : a.color)).map((c) => {
      const h = linearToHex(c); return [1, 3, 5].map((k) => parseInt(h.slice(k, k + 2), 16));
    });
    areas.map.forEach((a, i) => { px.data.set(colors[a], i * 4); px.data[i * 4 + 3] = 255; });
    const small = new OffscreenCanvas(areas.w, areas.h); small.getContext('2d').putImageData(px, 0, 0);
    ctx.imageSmoothingEnabled = true; ctx.drawImage(small, 0, 0, W, H);
  }
  if (hover >= 0 && areas) {
    // Fade everything except the area you're pointing at.
    const px = new ImageData(areas.w, areas.h);
    areas.map.forEach((a, i) => { if (a !== hover) px.data.set([169, 169, 167, 215], i * 4); });
    const small = new OffscreenCanvas(areas.w, areas.h); small.getContext('2d').putImageData(px, 0, 0);
    ctx.drawImage(small, 0, 0, W, H);
  }
  if (view === 'areas' && areas) {
    const size = Math.max(15, W / 34);
    ctx.font = `600 ${size}px "Avenir Next", system-ui, sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    areas.areas.forEach((a, i) => {
      if (hover >= 0 && hover !== i) return;
      const x = Math.min(W - size, Math.max(size, ((a.spot[0] + 0.5) * W) / areas.w)), y = Math.min(H - size, Math.max(size, ((a.spot[1] + 0.5) * H) / areas.h));
      ctx.fillStyle = '#161616'; ctx.beginPath(); ctx.arc(x, y, size * 0.8, 0, 7); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.fillText(i + 1, x, y + 1);
    });
  }
  if (spot) {
    ctx.lineWidth = 3; ctx.strokeStyle = '#fff'; ctx.beginPath(); ctx.arc(spot.x * W, spot.y * H, 11, 0, 7); ctx.stroke();
    ctx.lineWidth = 1.5; ctx.strokeStyle = '#000'; ctx.beginPath(); ctx.arc(spot.x * W, spot.y * H, 13, 0, 7); ctx.stroke();
  }
}

function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }

function quality(off) {
  if (off < 2) return 'Very close match';
  if (off < 5) return 'Close match';
  if (off < 10) return 'Near, but you will see a difference';
  return 'Your tubes can’t reach this color';
}

function row(tag, label, color, result, share) {
  const li = el(tag, 'pile'), pair = el('div', 'pair'), text = el('div');
  li.append(el('span', 'num', label), pair, text);
  for (const c of [color, result.color]) { const i = el('i'); i.style.background = linearToHex(c); pair.append(i); }
  text.append(el('div', 'recipe', result.list.length === 1 ? `${result.list[0].tube.name}, straight from the tube` : result.list.map((x) => `${x.parts} ${x.tube.name}`).join(' + ')));
  const dabs = el('div', 'dabs'); text.append(dabs);
  for (const x of result.list) { const i = el('i'); i.style.cssText = `flex:${x.parts};background:${x.tube.mass}`; dabs.append(i); }
  const how = el('div', 'how'); text.append(how);
  how.append(el('span', result.off >= 5 ? 'far' : '', quality(result.off)));
  if (share != null) how.append(`, ${share < 0.01 ? 'under 1' : Math.round(share * 100)}% of the painting`);
  return li;
}

function renderPiles() {
  hover = pinned = -1;
  const values = view === 'values', list = values ? grays : results;
  $('listTitle').textContent = values ? 'Grays to mix' : 'Piles to mix';
  $('piles').replaceChildren(...areas.areas.map((a, i) => {
    const li = row('li', i + 1, values ? gray(a.color) : a.color, list[i], a.share);
    li.dataset.i = i;
    li.onpointerenter = (e) => { if (e.pointerType === 'mouse') { hover = i; draw(); } };
    li.onpointerleave = (e) => { if (e.pointerType === 'mouse') { hover = pinned; draw(); } };
    // Tapping or clicking keeps the area highlighted.
    li.onclick = () => {
      pinned = pinned === i ? -1 : i; hover = pinned;
      document.querySelectorAll('#piles .pile').forEach((p, k) => p.classList.toggle('on', k === pinned));
      draw();
      if (pinned >= 0 && canvas.getBoundingClientRect().bottom < 80) canvas.scrollIntoView({ behavior: 'smooth', block: 'center' });
    };
    return li;
  }));
}

let round = 0;
async function remix() {
  $('advice').hidden = true;
  $('tubeCount').textContent = `${own.size} selected`;
  if (!areas) return;
  const me = ++round;
  if (!own.size) { $('status').textContent = 'Pick at least one tube.'; $('piles').replaceChildren(); $('spot').hidden = true; return; }
  $('status').textContent = 'Mixing…';
  const colors = areas.areas.map((a) => a.color);
  const [out, dull] = await Promise.all([ask('match', colors), ask('match', colors.map(gray), [], grayTubes()), spot && remixSpot()]);
  if (me !== round) return;
  results = out; grays = dull; $('status').textContent = 'Dark to light'; renderPiles(); draw();
}

async function remixSpot() {
  const mine = spot, seen = view, values = view === 'values', color = values ? gray(mine.color) : mine.color;
  const [r] = await ask('match', [color], [], values ? grayTubes() : owned());
  if (spot !== mine || view !== seen || !own.size) return;
  $('spot').replaceChildren(row('div', '◎', color, r)); $('spot').hidden = false;
}

function split() {
  const scale = Math.min(1, 300 / Math.max(canvas.width, canvas.height));
  const w = Math.max(8, Math.round(canvas.width * scale)), h = Math.max(8, Math.round(canvas.height * scale));
  const small = new OffscreenCanvas(w, h).getContext('2d'); small.imageSmoothingQuality = 'high';
  small.drawImage(picture, 0, 0, w, h);
  areas = findAreas(small.getImageData(0, 0, w, h).data, w, h, +$('count').value); results = [];
}

async function open(blob) {
  $('status').textContent = 'Reading the painting…';
  let next;
  try { next = await createImageBitmap(blob); } catch { $('status').textContent = 'That file didn’t open as an image. Try a JPG, PNG or WebP.'; return; }
  // See-through images get a white background, like canvas.
  picture = new OffscreenCanvas(next.width, next.height);
  const base = picture.getContext('2d');
  base.fillStyle = '#fff'; base.fillRect(0, 0, next.width, next.height); base.drawImage(next, 0, 0);
  const s = Math.min(1, 1400 / Math.max(picture.width, picture.height));
  canvas.width = Math.round(picture.width * s); canvas.height = Math.round(picture.height * s);
  spot = null; hover = -1; $('spot').hidden = true; areas = null; draw();
  await new Promise((r) => setTimeout(r)); split(); draw(); await remix();
}
const example = async (name) => {
  try { const r = await fetch(`examples/${name}.webp`); if (!r.ok) throw 0; await open(await r.blob()); } catch { $('status').textContent = 'Couldn’t load that example. Open a photo instead.'; }
};

canvas.onclick = (e) => {
  if (!picture || !own.size) return;
  const b = canvas.getBoundingClientRect(), x = (e.clientX - b.left) / b.width, y = (e.clientY - b.top) / b.height;
  // Average a small patch, because one pixel is mostly canvas texture and glare.
  const r = Math.max(2, Math.round(canvas.width / 150)), tmp = new OffscreenCanvas(canvas.width, canvas.height).getContext('2d');
  tmp.drawImage(picture, 0, 0, canvas.width, canvas.height);
  const d = tmp.getImageData(Math.round(x * canvas.width) - r, Math.round(y * canvas.height) - r, 2 * r + 1, 2 * r + 1).data, sum = [0, 0, 0]; let n = 0;
  for (let i = 0; i < d.length; i += 4) if (d[i + 3]) { for (let k = 0; k < 3; k++) sum[k] += toLinear(d[i + k] / 255); n++; }
  if (!n) return;
  spot = { x, y, color: sum.map((v) => v / n) }; draw(); remixSpot();
};

document.querySelectorAll('[data-view]').forEach((b) => { b.onclick = () => {
  view = b.dataset.view; document.querySelectorAll('[data-view]').forEach((o) => o.setAttribute('aria-pressed', o === b));
  if (results.length) renderPiles();
  if (spot) remixSpot();
  draw();
}; });
document.querySelectorAll('[data-example]').forEach((b) => { b.onclick = () => example(b.dataset.example); });
$('print').onclick = () => {
  if (!results.length) return;
  const was = view, mark = spot; view = 'areas'; spot = null; renderPiles(); draw();
  addEventListener('afterprint', () => { view = was; spot = mark; renderPiles(); draw(); }, { once: true });
  print();
};
$('count').oninput = () => { $('countOut').textContent = $('count').value; };
$('count').onchange = () => { if (picture) { split(); draw(); remix(); } };
$('file').onchange = (e) => { if (e.target.files[0]) open(e.target.files[0]); e.target.value = ''; };
const drop = $('drop');
addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
addEventListener('dragleave', (e) => { if (!e.relatedTarget) drop.classList.remove('over'); });
addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('over'); if (e.dataTransfer.files[0]) open(e.dataTransfer.files[0]); });
addEventListener('paste', (e) => { const f = [...(e.clipboardData?.files || [])][0]; if (f) open(f); });

function renderTubes() {
  const families = [...new Set(TUBES.map((t) => t.family))];
  $('tubes').replaceChildren(...families.map((f) => {
    const g = el('div', 'family');
    for (const t of TUBES.filter((x) => x.family === f).map(tube)) {
      const b = el('button', 'tube'), sw = el('span', 'sw'); b.append(sw, t.name);
      for (const c of [t.mass, t.tint || t.mass]) { const i = el('i'); i.style.background = c; sw.append(i); }
      b.setAttribute('aria-pressed', own.has(t.id));
      b.onclick = () => { own.has(t.id) ? own.delete(t.id) : own.add(t.id); b.setAttribute('aria-pressed', own.has(t.id)); store.set('own', [...own]); remix(); };
      g.append(b);
    }
    return g;
  }));
}

$('suggest').onclick = async () => {
  if (!areas || !own.size) return;
  const p = $('advice'), me = round; p.hidden = false; p.textContent = 'Trying every other tube…'; $('suggest').disabled = true;
  const best = await ask('suggest', areas.areas.map((a) => a.color), TUBES.filter((t) => !own.has(t.id)).map(tube));
  $('suggest').disabled = false;
  if (me !== round) return;
  const n = best?.helps.map((i) => i + 1);
  p.textContent = best ? `${best.tube.name}. It gets you closer on ${n.length > 1 ? `piles ${n.slice(0, -1).join(', ')} and ${n.at(-1)}` : `pile ${n[0]}`}.`
    : results.some((r) => r.off >= 5) ? 'No single tube helps much. Some colors here are brighter than these paints can get.'
    : 'None. Your tubes already cover this painting well.';
};

const sel = $('tuneTube');
sel.append(...TUBES.map((t) => { const o = el('option', '', t.name); o.value = t.id; return o; }));
const showTune = () => { const t = tube(TUBES.find((x) => x.id === sel.value)); $('tuneMass').value = t.mass; $('tintWrap').hidden = !t.tint; if (t.tint) $('tuneTint').value = t.tint; $('tuneReset').hidden = !tuned[sel.value]; };
const saveTune = () => { store.set('tuned', tuned); showTune(); renderTubes(); remix(); };
sel.onchange = showTune;
$('tuneMass').onchange = () => { tuned[sel.value] = { ...tuned[sel.value], mass: $('tuneMass').value }; saveTune(); };
$('tuneTint').onchange = () => { tuned[sel.value] = { ...tuned[sel.value], tint: $('tuneTint').value }; saveTune(); };
$('tuneReset').onclick = () => { delete tuned[sel.value]; saveTune(); };

renderTubes(); showTune(); example('girl-with-a-pearl-earring');
