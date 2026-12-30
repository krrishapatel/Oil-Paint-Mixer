import { TUBES, STARTER } from './tubes.js';
import { findAreas } from './areas.js';
import { linearToHex, hexToLinear, linearToLab, deltaE, percent, toLinear, toGamma } from './color.js';
import { WHITES, sample, readPaint } from './photo.js';
import { describe, amountWords } from './fix.js';
import { paintOrder, paintAmounts } from './plan.js';
import { Player, LENGTH } from './player.js';

const LINEAR = Float64Array.from({ length: 256 }, (_, i) => toLinear(i / 255));
const $ = (id) => document.getElementById(id);
const store = {
  get(k, d) { try { return JSON.parse(localStorage.getItem('paint:' + k)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem('paint:' + k, JSON.stringify(v)); } catch {} },
};

let own = new Set(store.get('own', STARTER));
let tuned = store.get('tuned', {}), learned = {};
// Photos of real piles. Anything malformed is dropped.
const isPhoto = (o) => Array.isArray(o?.color) && o.color.length === 3 && o.color.every(Number.isFinite) && o.parts && Object.keys(o.parts).length > 0
  && Object.entries(o.parts).every(([id, n]) => n > 0 && TUBES.some((t) => t.id === id));
let seen = [store.get('seen', [])].flat().filter(isPhoto);
let view = 'paint', picture = null, areas = null, results = [], grays = [], hover = -1, pinned = -1, spot = null;
const tube = (t) => ({ ...t, ...tuned[t.id], learned: learned[t.id] });
const owned = () => TUBES.filter((t) => own.has(t.id)).map(tube);

// The search runs in a worker so the page never freezes.
const worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
const waiting = new Map();
let jobs = 0;
worker.onmessage = ({ data }) => { waiting.get(data.id)?.(data.out); waiting.delete(data.id); };
worker.onerror = () => { $('status').textContent = 'The mixer stopped working. Reload the page.'; };
const send = (data) => new Promise((done) => { const id = ++jobs; waiting.set(id, done); worker.postMessage({ ...data, id }); });
const ask = (job, colors, spares, tubes = owned()) => send({ job, tubes, colors, spares });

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
  if (view === 'photo' || view === 'paint' || !areas) ctx.drawImage(picture, 0, 0, W, H);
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
  const match = `${percent(off)}% match`;
  return off < 5 ? match : off < 10 ? `${match}, you will see a difference` : `${match}, your tubes can’t reach this color`;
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
  if (share != null) how.append(`, covers ${share < 0.01 ? 'under 1' : Math.round(share * 100)}% of the painting`);
  const fix = el('button', 'link fixit', 'Fix my pile'); how.append(fix);
  fix.onclick = (e) => { e.stopPropagation(); openFix(`Fix pile ${label === '◎' ? 'for this spot' : label}`, result, color); };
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
      if (view === 'paint') setView('photo');
      pinned = pinned === i ? -1 : i; hover = pinned;
      document.querySelectorAll('#piles .pile').forEach((p, k) => p.classList.toggle('on', k === pinned));
      draw();
      if (pinned >= 0 && canvas.getBoundingClientRect().bottom < 80) canvas.scrollIntoView({ behavior: 'smooth', block: 'center' });
    };
    return li;
  }));
}

let round = 0, under = [];
async function remix() {
  $('advice').hidden = true;
  $('tubeCount').textContent = `${own.size} selected`;
  if (!areas) return;
  const me = ++round;
  if (!own.size) { $('status').textContent = 'Pick at least one tube.'; $('piles').replaceChildren(); $('spot').hidden = true; $('plan').hidden = true; results = grays = []; draw(); player.stop(); showView(); return; }
  $('status').textContent = 'Mixing…';
  const colors = areas.areas.map((a) => a.color);
  // The painting sticks to your own tubes, even for its gray first layer.
  const mine = grayTubes().every((t) => own.has(t.id)), grayed = colors.map(gray);
  const [out, dull, first] = await Promise.all([ask('match', colors), ask('match', grayed, [], grayTubes()), mine ? null : ask('match', grayed), spot && remixSpot()]);
  if (me !== round) return;
  if (!out || !dull || (!mine && !first)) { $('status').textContent = 'Something went wrong while mixing. Reload the page.'; return; }
  results = out; grays = dull; under = first || dull; $('status').textContent = 'Dark to light'; renderPiles(); renderPlan(); draw(); showView(); if (view === 'paint') startPainting();
}

async function remixSpot() {
  const mine = spot, was = view, values = view === 'values', color = values ? gray(mine.color) : mine.color;
  const out = await ask('match', [color], [], values ? grayTubes() : owned()), r = out?.[0];
  if (!out || spot !== mine || view !== was || !own.size) return;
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
  spot = null; hover = -1; $('spot').hidden = true; areas = null; results = grays = []; mixed.clear(); photos++; player.stop(); draw(); showView();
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

// The painting being painted.
const calm = matchMedia('(prefers-reduced-motion: reduce)'), canSave = !!Player.videoType() && !!HTMLCanvasElement.prototype.captureStream;
const TONES = ['darks', 'middle tones', 'lights'];
let painted = '', photos = 0, spoke = 0, state = 'waiting', resume = false;
const player = new Player($('stage'), (news) => {
  if (news.time != null) { showTime(news.time); return; }
  const [chip, text] = $('now').children;
  if (news.state || news.ready) {
    if (news.state) { state = news.state; spoke = 0; }
    if (state === 'waiting' || state === 'done' || state === 'failed') chip.style.visibility = 'hidden';
    if (state === 'waiting') text.textContent = 'Painting…';
    if (state === 'done' && news.state) text.textContent = `Finished with ${news.tubes} ${news.tubes === 1 ? 'tube' : 'tubes'} of paint.`;
    if (state === 'failed') text.textContent = 'The painting stopped working. Reload the page.';
    if (state !== 'playing' && state !== 'paused') markPiles([]);
    controls(); return;
  }
  // Change the words slowly enough to read.
  if (!news.now && performance.now() - spoke < 1100) return;
  spoke = performance.now();
  const { name, tone, from: [a, b], half, color } = news;
  chip.style.cssText = `background:${linearToHex(color)}`;
  const recipe = (r) => (r.list.length === 1 ? `${r.list[0].tube.name}, straight from the tube` : r.list.map((x) => `${x.parts} ${x.tube.name}`).join(' + '));
  const paint = news.gray ? 'thin paint to plan the lights and darks' : b == null ? `pile ${a + 1}, ${recipe(results[a])}` : half ? `equal parts of piles ${a + 1} and ${b + 1}` : `3 parts pile ${a + 1} + 1 part pile ${b + 1}`;
  text.textContent = `${name}, ${TONES[tone]}: ${paint}`;
  markPiles(news.gray ? [] : [a, b]);
});
const markPiles = (on) => [...$('piles').children].forEach((li, i) => li.classList.toggle('now', on.includes(i)));
function controls() {
  const rec = !!player.recorder;
  $('playPause').textContent = { playing: 'Pause', done: 'Play again' }[state] || 'Play';
  $('playPause').disabled = rec || state === 'waiting' || state === 'failed';
  $('seek').disabled = rec || state === 'failed';
  $('skip').hidden = rec || (state !== 'playing' && state !== 'paused');
  $('video').hidden = !canSave || state === 'failed' || !player.ready;
  $('video').textContent = rec ? 'Recording, keep this tab open. Cancel' : 'Save video';
}
const clock = (s) => `0:${String(Math.floor(s)).padStart(2, '0')}`;
function showTime(s) {
  if (!player.held) $('seek').value = s;
  $('time').textContent = `${clock(s)} / ${clock(LENGTH)}`; $('seek').setAttribute('aria-valuetext', `${Math.floor(s)} of ${LENGTH} seconds`);
}
$('seek').max = LENGTH;
// Painting waits while you drag, then carries on from there if it was playing.
$('seek').oninput = () => { player.held = true; player.seek(+$('seek').value); };
['change', 'pointerup', 'pointercancel', 'blur'].forEach((e) => $('seek').addEventListener(e, () => { player.held = false; }));
$('stage').onclick = () => { if (!$('playPause').disabled) player.toggle(); };
function startPainting() {
  if (!results.length) return;
  // Only start over when the picture or its paint changed.
  const key = JSON.stringify([photos, results.map((r) => r.list), under.map((r) => r.list)]);
  if (key === painted && player.paint) { if (resume && state === 'paused') player.toggle(); resume = false; return; }
  painted = key; resume = false; $('now').children[0].style.visibility = 'hidden'; $('now').children[1].textContent = 'Painting…';
  const s = Math.min(1, (innerWidth < 700 ? 600 : 800) / Math.max(picture.width, picture.height)), even = (v) => Math.max(8, 2 * Math.round((v * s) / 2)), w = even(picture.width), h = even(picture.height); // video needs even sizes
  const small = new OffscreenCanvas(w, h).getContext('2d'); small.imageSmoothingQuality = 'high'; small.drawImage(picture, 0, 0, w, h);
  const d = small.getImageData(0, 0, w, h).data, rgb = new Float32Array(w * h * 3);
  for (let i = 0; i < w * h; i++) for (let c = 0; c < 3; c++) rgb[i * 3 + c] = LINEAR[d[i * 4 + c]];
  player.load({ rgb, w, h, piles: results.map((r) => r.list), grays: under.map((r) => r.list), white: tube(TUBES[0]) }, { play: !calm.matches, finish: calm.matches });
}
function showView() {
  const painting = view === 'paint' && results.length > 0;
  $('view').hidden = painting; $('stage').hidden = $('play').hidden = !painting;
}
function setView(next) {
  if (view === 'paint' && next !== 'paint') resume = state === 'playing';
  view = next; document.querySelectorAll('[data-view]').forEach((o) => o.setAttribute('aria-pressed', o.dataset.view === view));
  if (results.length) renderPiles();
  if (spot) remixSpot();
  draw(); showView();
  if (view === 'paint') startPainting(); else player.pause();
}
document.querySelectorAll('[data-view]').forEach((b) => { b.onclick = () => setView(b.dataset.view); });
$('playPause').onclick = () => player.toggle();
$('skip').onclick = () => player.seek(LENGTH);
$('video').onclick = async () => {
  if (player.recorder) { player.pause(); return; }
  let blob = null;
  try { const film = player.record(); controls(); blob = await film; } catch { $('now').children[1].textContent = 'This browser couldn’t record the video.'; }
  controls();
  if (!blob) return;
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `painting.${blob.type.includes('mp4') ? 'mp4' : 'webm'}`; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
};
document.querySelectorAll('[data-example]').forEach((b) => { b.onclick = () => example(b.dataset.example); });
$('print').onclick = () => {
  if (!results.length) return;
  print();
};
addEventListener('beforeprint', () => {
  if (!results.length) return;
  const was = view, mark = spot; view = 'areas'; spot = null; player.pause(); renderPiles(); draw(); showView();
  addEventListener('afterprint', () => { view = was; spot = mark; renderPiles(); draw(); showView(); }, { once: true });
});
$('count').oninput = () => { $('countOut').textContent = $('count').value; };
$('count').onchange = () => { if (picture) { split(); draw(); remix(); } };
$('file').onchange = (e) => { if (e.target.files[0]) open(e.target.files[0]); e.target.value = ''; };
const drop = $('drop');
addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
addEventListener('dragleave', (e) => { if (!e.relatedTarget) drop.classList.remove('over'); });
// While a pile is being checked, a dropped or pasted photo is a photo of that pile.
const receive = (file) => { if (file) (dialog.open ? openPhoto : open)(file); };
addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('over'); receive(e.dataTransfer.files[0]); });
addEventListener('paste', (e) => { const f = [...(e.clipboardData?.files || [])][0]; receive(f); });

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
const showTune = () => { const t = tube(TUBES.find((x) => x.id === sel.value)); $('tuneMass').value = t.mass; $('tintWrap').hidden = $('snapTint').hidden = $('snapMass').hidden = !t.tint; if (t.tint) $('tuneTint').value = t.tint; $('tuneReset').hidden = !tuned[sel.value]; };
const saveTune = async () => { store.set('tuned', tuned); showTune(); renderTubes(); await relearn(); remix(); };
sel.onchange = showTune;
$('tuneMass').onchange = () => { tuned[sel.value] = { ...tuned[sel.value], mass: $('tuneMass').value }; saveTune(); };
$('tuneTint').onchange = () => { tuned[sel.value] = { ...tuned[sel.value], tint: $('tuneTint').value }; saveTune(); };
$('tuneReset').onclick = () => { delete tuned[sel.value]; saveTune(); };

function renderPlan() {
  const cm = $('unit').value === 'cm' ? 1 : 2.54, wide = Math.min(1000 / cm, Math.max(1, +$('wide').value || 16)), tall = (wide * canvas.height) / canvas.width;
  $('size').textContent = `× ${+tall.toFixed(1)} tall`;
  const plan = paintAmounts(areas.areas, results, wide * cm, tall * cm, $('thick').value), ml = (v) => (v < 1 ? 'under 1 ml' : `${Math.round(v)} ml`);
  const why = {
    Darks: 'Keep these thin, so lighter paint can go over them.', 'Middle tones': 'Biggest areas first.',
    Lights: 'Use a clean brush, so the darks don’t gray them.', 'Small accents': 'Save these for the end.',
  };
  const first = el('li', '', 'Underpainting: block in the shapes with thin gray paint, using the Light and dark view.');
  $('steps').replaceChildren(first, ...paintOrder(areas.areas).map((s) => {
    const li = el('li', '', `${s.name}. ${why[s.name]}`), chips = el('div', 'chips'); li.append(chips);
    for (const i of s.piles) { const c = el('span'), sw = el('i'); sw.style.background = linearToHex(areas.areas[i].color); c.append(sw, `Pile ${i + 1}, ${ml(plan.piles[i])}`); chips.append(c); }
    return li;
  }));
  $('squeeze').replaceChildren(...plan.tubes.map((x) => { const li = el('li'), sw = el('i'); sw.style.background = x.tube.mass; li.append(sw, el('span', '', x.tube.name), el('span', '', ml(x.ml))); return li; }));
  $('squeezeNote').textContent = `About ${ml(plan.total)} in all, with some spare. A small tube holds 37 ml. This leaves out the underpainting. Squeeze out a third at a time, because paint skins over.`;
  $('plan').hidden = false;
}
$('unit').onchange = () => { $('wide').value = +($('wide').value * ($('unit').value === 'cm' ? 2.54 : 1 / 2.54)).toFixed(1); if (results.length) renderPlan(); };
for (const id of ['wide', 'thick']) $(id).oninput = () => { if (results.length) renderPlan(); };

// Checking a real pile with a photo.
const every = () => TUBES.map(tube), dialog = $('fix'), photo = $('fixView'), pen = photo.getContext('2d', { willReadFrequently: true });
const mixed = new Map(); // piles already started, so a second photo continues from the first fix
let job = null, shot = null, tap = 'white', marks = {}, note = null, check = 0;

async function relearn() {
  const now = seen, out = await send({ job: 'learn', seen, tubes: TUBES.map((t) => ({ ...t, ...tuned[t.id] })) });
  if (now !== seen) return; // a newer photo arrived meanwhile
  learned = out || {};
  store.set('seen', seen); $('learned').hidden = !seen.length;
  $('learned').firstElementChild.textContent = `Your recipes use what it learned from ${seen.length} photo${seen.length === 1 ? '' : 's'} of your paint.`;
}
const partsText = (parts) => Object.entries(parts).map(([id, n]) => `${+n.toFixed(1)} ${TUBES.find((t) => t.id === id).name}`).join(' + ');

function startPhoto() {
  shot = null; marks = {}; note = null; check++;
  $('fixPhoto').hidden = $('fixAdded').hidden = true; $('fixOut').replaceChildren();
  $('fixFresh').hidden = !mixed.has(job.key);
  $('fixPile').textContent = `${job.target ? 'You mixed' : 'Swatch'}: ${partsText(job.parts)}`;
}
function openFix(title, result, target) {
  const key = target ? linearToHex(target) : '', recipe = result.parts || Object.fromEntries(result.list.map((x) => [x.tube.id, x.parts]));
  job = { key, recipe, parts: mixed.get(key) || recipe, target, tubes: view === 'values' ? grayTubes() : owned() };
  $('fixTitle').textContent = title; startPhoto(); dialog.showModal();
}
function drawPhoto() {
  pen.putImageData(shot, 0, 0);
  for (const [k, m] of Object.entries(marks)) {
    for (const [w, c, r] of [[3, '#fff', m.r], [1.5, '#000', m.r + 2]]) { pen.lineWidth = w; pen.strokeStyle = c; pen.beginPath(); pen.arc(m.x, m.y, r, 0, 7); pen.stroke(); }
    pen.font = '600 18px system-ui, sans-serif'; pen.lineWidth = 4; pen.strokeStyle = '#000'; pen.fillStyle = '#fff';
    const y = m.y > 40 ? m.y - m.r - 9 : m.y + m.r + 22; pen.textAlign = 'center'; pen.strokeText(k === 'white' ? 'White' : 'Paint', m.x, y); pen.fillText(k === 'white' ? 'White' : 'Paint', m.x, y);
  }
  document.querySelectorAll('[data-tap]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.tap === tap));
}
$('fixFile').onchange = (e) => { if (e.target.files[0]) openPhoto(e.target.files[0]); e.target.value = ''; };
$('fixFresh').onclick = () => { mixed.delete(job.key); job = { ...job, parts: job.recipe }; startPhoto(); };
async function openPhoto(file) {
  const mine = job; let img;
  try { img = await createImageBitmap(file); } catch { $('fixOut').textContent = 'That file didn’t open as an image. Try a JPG, PNG or WebP.'; return; }
  if (mine !== job) return;
  startPhoto();
  const s = Math.min(1, 1000 / Math.max(img.width, img.height));
  photo.width = Math.round(img.width * s); photo.height = Math.round(img.height * s);
  pen.drawImage(img, 0, 0, photo.width, photo.height); shot = pen.getImageData(0, 0, photo.width, photo.height);
  tap = 'white'; $('fixPhoto').hidden = false; drawPhoto();
}
document.querySelectorAll('[data-tap]').forEach((b) => { b.onclick = () => { tap = b.dataset.tap; drawPhoto(); }; });
photo.onclick = (e) => {
  const b = photo.getBoundingClientRect(), x = Math.round(((e.clientX - b.left) * photo.width) / b.width), y = Math.round(((e.clientY - b.top) * photo.height) / b.height);
  marks[tap] = { x, y, r: Math.max(5, Math.round(Math.max(photo.width, photo.height) / 70)) };
  if (tap === 'white' && !marks.paint) tap = 'paint';
  drawPhoto(); readPhoto();
};
$('fixWhite').onchange = () => { if (shot) readPhoto(); };

async function readPhoto() {
  if (!marks.white || !marks.paint) return;
  const mine = job, me = ++check, out = $('fixOut'), stale = () => mine !== job || me !== check;
  $('fixAdded').hidden = true;
  const at = (m) => sample(shot, m.x, m.y, m.r), read = readPaint(at(marks.white), at(marks.paint), $('fixWhite').value === 'paper' ? WHITES.paper : hexToLinear(tube(TUBES[0]).mass));
  // Tapping again corrects this photo instead of counting twice.
  if (note) { seen = seen.filter((o) => o !== note); note = null; await relearn(); if (stale()) return; }
  if (read.problem) { out.textContent = read.problem; return; }
  // Remember what this pile is made of, because its recipe on the page may change.
  if (mine.key) mixed.set(mine.key, mine.parts);
  out.textContent = 'Checking…';
  const expected = await send({ job: 'expect', parts: mine.parts, tubes: every() });
  if (stale() || !expected) return;
  const surprise = deltaE(linearToLab(expected), linearToLab(read.color));
  if (surprise < 35) { note = { parts: { ...mine.parts }, color: read.color.map((v) => +v.toFixed(5)) }; seen = [...seen, note].slice(-80); }
  await relearn();
  if (stale()) return;
  const doubt = note ? null : el('p', '', 'This is very far from what those paints should make, so it won’t learn from this photo. Check both taps.');
  if (!mine.target) {
    out.replaceChildren(doubt || el('p', '', `Learned. Your paint is a ${percent(surprise)}% match to what it expected, and your recipes now use yours.`)); return;
  }
  const fix = await send({ job: 'fix', parts: mine.parts, color: read.color, target: mine.target, tubes: mine.tubes.map((t) => tube(TUBES.find((x) => x.id === t.id))), spares: every() });
  if (stale() || !fix) return;
  const pair = el('div', 'pair'), ends = el('div', 'ends'), say = el('p');
  for (const c of [mine.target, read.color]) { const i = el('i'); i.style.background = linearToHex(c); pair.append(i); }
  ends.append(el('span', '', 'The painting'), el('span', '', 'Your pile'));
  say.append(el('strong', '', `${percent(fix.now)}% match. ${describe(read.color, mine.target)}`));
  const parts = [pair, ends, say];
  if (doubt) parts.push(doubt);
  if (fix.adds.length) {
    for (const a of fix.adds) { const n = Math.round(1 / a.fraction); parts.push(el('p', '', `Add ${amountWords(a.fraction)} ${a.tube.name}: about 1 part to ${n} part${n > 1 ? 's' : ''} of your pile.`)); }
    parts.push(el('p', 'hint', `That should bring it to about ${percent(fix.after)}%. Add it in two goes, mixing in between.`));
    job.adds = fix.adds; $('fixAdded').hidden = false;
  } else parts.push(el('p', '', fix.now < 2 ? 'Go paint with it.' : fix.now < 4 ? 'That’s close enough to paint with.' : 'Nothing in your tubes gets it closer.'));
  out.replaceChildren(...parts);
  ($('fixAdded').hidden ? out : $('fixAdded')).scrollIntoView({ block: 'end', behavior: 'smooth' });
}
$('fixAdded').onclick = () => {
  const parts = { ...job.parts };
  for (const a of job.adds) parts[a.tube.id] = (parts[a.tube.id] || 0) + a.parts;
  job = { ...job, parts }; mixed.set(job.key, parts); startPhoto();
  $('fixOut').textContent = 'Now take another photo to check it.';
};
$('fixClose').onclick = () => dialog.close();
dialog.onclose = () => { job = null; check++; remix(); };
$('forget').onclick = async () => { seen = []; mixed.clear(); await relearn(); remix(); };
const snap = (name, parts) => openFix(`${sel.selectedOptions[0].textContent}, ${name}`, { parts });
$('snapMass').onclick = () => snap('straight', { [sel.value]: 1 });
$('snapTint').onclick = () => snap('with white', { [sel.value]: 1, white: 4 });

// A link can open on one view, like #areas.
if (document.querySelector(`[data-view="${CSS.escape(location.hash.slice(1))}"]`)) setView(location.hash.slice(1));
if (window !== top) document.body.classList.add('framed');
renderTubes(); showTune(); await relearn(); example('girl-with-a-pearl-earring');
