// Plays a painting back stroke by stroke, and can save it as a video.
import { toGamma } from './color.js';
import { PaintCanvas } from './canvas.js';
import { loadPalette } from './strokes.js';

const SECONDS = [3, 6, 7, 7, 6]; // for each layer
export const LENGTH = SECONDS.reduce((a, b) => a + b);
const MARKS = [6, 4, 4, 4, 3]; // saved points in each layer, for jumping back quickly
const SCREEN = Uint8Array.from({ length: 4097 }, (_, i) => Math.round(255 * toGamma(i / 4096)));

export class Player {
  // `tell` hears about each stroke as the brush moves, { time } in seconds, and { state } when playing, paused, waiting or done.
  constructor(canvas, tell) { this.el = canvas; this.tell = tell; this.ctx = canvas.getContext('2d'); this.run = 0; this.playing = false; }

  load({ rgb, w, h, piles, grays, white }, { play = true, finish = false } = {}) {
    this.stop();
    this.el.width = w; this.el.height = h;
    this.paint = new PaintCanvas(w, h); this.pixels = this.ctx.createImageData(w, h); this.pixels.data.fill(255);
    this.colors = [loadPalette(piles, white), loadPalette(grays, white)];
    this.layers = []; this.marks = []; this.ready = false; this.held = false; this.rewind(); this.playing = play;
    if (finish) this.target = LENGTH;
    this.worker = new Worker(new URL('./painter.js', import.meta.url), { type: 'module' });
    this.worker.onmessage = ({ data }) => {
      if (data.done) { this.ready = true; this.worker.terminate(); this.worker = null; this.tell({ ready: true }); } else {
        // Longer strokes take longer.
        let sum = 0; const ends = data.strokes.map((s) => (sum += Math.sqrt(s.r * s.points.length)));
        this.layers.push({ ...data, ends: ends.map((e) => e / sum) });
      }
    };
    this.worker.onerror = () => { this.stop(); this.tell({ state: 'failed' }); };
    this.worker.postMessage({ rgb, w, h, piles, grays, white });
    this.tell({ state: finish ? 'waiting' : play ? 'playing' : 'paused' });
    this.loop();
  }

  loop() {
    const me = ++this.run; let last = null;
    const frame = (now) => {
      if (me !== this.run) return;
      // A slow frame slows the painting down instead of skipping ahead.
      const dt = last == null ? 0 : Math.min(0.05, (now - last) / 1000); last = now;
      if (this.target != null) this.chase(); else if (this.playing && !this.held) this.advance(dt); else return void requestAnimationFrame(frame);
      this.tell({ time: this.target ?? this.time });
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }

  whole() { return [0, 0, this.el.width - 1, this.el.height - 1]; }
  rewind() { this.target = null; this.at = 0; this.next = 0; this.part = 0; this.paint.clear(); this.show(this.whole()); this.tell({ time: 0 }); }

  // Seconds since the first stroke.
  get time() { return SECONDS.slice(0, this.at).reduce((a, b) => a + b, 0) + (SECONDS[this.at] || 0) * Math.min(1, this.part); }

  advance(dt) {
    const layer = this.layers[this.at];
    if (!layer) { if (this.ready) this.end(); return; }
    this.part += dt / SECONDS[this.at];
    let box = null, stroke = null;
    while (this.next < layer.strokes.length && layer.ends[this.next] <= this.part) { stroke = layer.strokes[this.next]; box = this.grow(box, this.brush(layer)); }
    if (box) this.show(box);
    if (stroke) this.describe(layer, stroke);
    if (this.next >= layer.strokes.length) this.turn();
  }
  turn() { this.at++; this.next = 0; this.part = 0; }

  // Jump to a time in seconds. Going back starts from the nearest saved point.
  seek(time) {
    if (this.recorder || !this.paint) return;
    this.target = Math.max(0, Math.min(LENGTH, time));
    if (this.done) { this.done = false; this.tell({ state: 'paused' }); }
    const now = this.time, best = this.marks.filter((m) => m.time <= this.target && (this.target < now || m.time > now)).sort((a, b) => b.time - a.time)[0];
    if (best) { this.paint.restore(best.copy); this.at = best.at; this.next = best.next; this.part = best.part; this.show(this.whole()); }
  }

  // Paints toward the target for a moment, then lets the screen catch up.
  chase() {
    const stop = performance.now() + 40; let layer;
    while ((layer = this.layers[this.at])) {
      const start = this.time - SECONDS[this.at] * this.part, part = (this.target - start) / SECONDS[this.at];
      while (this.next < layer.strokes.length && layer.ends[this.next] <= part + 1e-6) {
        this.part = layer.ends[this.next]; this.brush(layer);
        if (performance.now() > stop) { this.show(this.whole()); return; }
      }
      if (this.next >= layer.strokes.length) { this.turn(); continue; }
      this.part = Math.max(this.part, part); this.target = null; this.show(this.whole());
      this.describe(layer, layer.strokes[Math.max(0, this.next - 1)], true); return;
    }
    this.show(this.whole());
    if (this.ready) { this.target = null; this.end(); }
  }

  describe(layer, stroke, now) { const { from, half, color } = this.colors[layer.gray ? 1 : 0][stroke.paint]; this.tell({ name: layer.name, tone: stroke.tone, gray: layer.gray, from, half, color, now }); }

  // Paints the next stroke, saving the canvas first if it's time to.
  brush(layer) {
    const n = MARKS[this.at], end = (i) => (i ? layer.ends[i - 1] : 0), part = end(this.next);
    if (this.next === 0 || Math.floor(part * n) > Math.floor(end(this.next - 1) * n)) {
      const { at, next } = this;
      if (!this.marks.some((m) => m.at === at && m.next === next)) this.marks.push({ at, next, part, time: SECONDS.slice(0, at).reduce((a, b) => a + b, 0) + SECONDS[at] * part, copy: this.paint.save() });
    }
    const s = layer.strokes[this.next++];
    return this.paint.lay(s, this.colors[layer.gray ? 1 : 0][s.paint]);
  }
  grow(a, b) { return !b ? a : !a ? b : [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])]; }

  end() {
    this.playing = false; this.done = true;
    const used = new Set(this.layers.flatMap((l) => [...new Set(l.strokes.map((s) => s.paint))].flatMap((p) => this.colors[l.gray ? 1 : 0][p].tubes)));
    this.tell({ time: LENGTH }); this.tell({ state: 'done', tubes: used.size }); this.recorder?.stop();
  }
  toggle() {
    if (this.done) { this.done = false; this.rewind(); this.playing = true; } else this.playing = !this.playing;
    this.tell({ state: this.playing ? 'playing' : 'paused' });
  }
  pause() { this.cancel(); if (this.playing) this.toggle(); }
  cancel() { if (this.recorder) { this.recorder.dropped = true; this.recorder.stop(); } }
  stop() {
    this.run++; this.playing = false; this.done = false; this.worker?.terminate(); this.worker = null;
    this.cancel();
  }

  // Draws a rectangle, lit from the top left so the ridges of paint catch the light.
  show([x0, y0, x1, y1]) {
    const { rgb, height: H, w, h } = this.paint, d = this.pixels.data;
    x0 = Math.max(0, x0 - 1); y0 = Math.max(0, y0 - 1); x1 = Math.min(w - 1, x1 + 1); y1 = Math.min(h - 1, y1 + 1);
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const i = y * w + x, inside = x && y && x < w - 1 && y < h - 1;
      const light = inside ? Math.min(1.16, Math.max(0.86, 1 + 0.09 * (H[i + w + 1] - H[i - w - 1]))) : 1;
      for (let c = 0; c < 3; c++) { const v = rgb[i * 3 + c] * light; d[i * 4 + c] = SCREEN[v >= 1 ? 4096 : v <= 0 ? 0 : (v * 4096) | 0]; }
    }
    this.ctx.putImageData(this.pixels, 0, 0, x0, y0, x1 - x0 + 1, y1 - y0 + 1);
  }

  static videoType() { return globalThis.MediaRecorder && ['video/mp4;codecs=avc1.640028', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm'].find((t) => MediaRecorder.isTypeSupported(t)); }

  // Plays from the start and resolves with the video, or null if it was interrupted.
  record() {
    const type = Player.videoType(), parts = [], stream = this.el.captureStream(30);
    const rec = (this.recorder = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 8e6 }));
    // A hidden tab stops drawing, so stop recording until it's back.
    const hide = () => { if (rec.state !== 'inactive') document.hidden ? rec.pause() : rec.resume(); };
    document.addEventListener('visibilitychange', hide);
    return new Promise((resolve) => {
      rec.ondataavailable = (e) => { if (e.data.size) parts.push(e.data); };
      rec.onstop = () => { if (this.recorder === rec) this.recorder = null; document.removeEventListener('visibilitychange', hide); stream.getTracks().forEach((t) => t.stop()); resolve(rec.dropped || !parts.length ? null : new Blob(parts, { type: type.split(';')[0] })); };
      this.done = this.held = false; this.rewind(); rec.start(500); this.playing = true; this.tell({ state: 'playing' });
    });
  }
}
