// Plays a painting back stroke by stroke, and can save it as a video.
import { toGamma } from './color.js';
import { PaintCanvas } from './canvas.js';
import { loadPalette } from './strokes.js';

const SECONDS = [3, 6, 7, 7, 6]; // for each layer
const SCREEN = Uint8Array.from({ length: 4097 }, (_, i) => Math.round(255 * toGamma(i / 4096)));

export class Player {
  // `tell` hears about each stroke as the brush moves, and { state } when playing, paused, waiting or done.
  constructor(canvas, tell) { this.el = canvas; this.tell = tell; this.ctx = canvas.getContext('2d'); this.run = 0; this.playing = false; }

  load({ rgb, w, h, piles, grays, white }, { play = true, finish = false } = {}) {
    this.stop();
    this.el.width = w; this.el.height = h;
    this.paint = new PaintCanvas(w, h); this.pixels = this.ctx.createImageData(w, h); this.pixels.data.fill(255);
    this.colors = [loadPalette(piles, white), loadPalette(grays, white)];
    this.layers = []; this.ready = false; this.rewind(); this.playing = play; this.finish = finish;
    this.worker = new Worker(new URL('./painter.js', import.meta.url), { type: 'module' });
    this.worker.onmessage = ({ data }) => {
      if (data.done) { this.ready = true; this.worker.terminate(); this.worker = null; this.tell({ ready: true }); } else {
        // Longer strokes take longer.
        let sum = 0; const ends = data.strokes.map((s) => (sum += Math.sqrt(s.r * s.points.length)));
        this.layers.push({ ...data, ends: ends.map((e) => e / sum) });
      }
      if (this.finish && this.ready) { this.finish = false; this.jump(); }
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
      if (this.playing) this.advance(dt);
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }

  rewind() { this.used = new Set(); this.at = 0; this.next = 0; this.time = 0; this.paint.clear(); this.show([0, 0, this.el.width - 1, this.el.height - 1]); }

  advance(dt) {
    const layer = this.layers[this.at];
    if (!layer) { if (this.ready) this.end(); return; }
    this.time += dt / SECONDS[this.at];
    let box = null, stroke = null;
    while (this.next < layer.strokes.length && layer.ends[this.next] <= this.time) { stroke = layer.strokes[this.next++]; box = this.grow(box, this.brush(layer, stroke)); }
    if (box) this.show(box);
    if (stroke) { const { from, half, color } = this.colors[layer.gray ? 1 : 0][stroke.paint]; this.tell({ name: layer.name, tone: stroke.tone, gray: layer.gray, from, half, color }); }
    if (this.next >= layer.strokes.length) { this.at++; this.next = 0; this.time = 0; }
  }

  brush(layer, s) {
    const paint = this.colors[layer.gray ? 1 : 0][s.paint];
    paint.tubes.forEach((t) => this.used.add(t));
    return this.paint.lay(s, paint);
  }
  grow(a, b) { return !b ? a : !a ? b : [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])]; }

  // Skip straight to the finished painting.
  jump() {
    for (; this.at < this.layers.length; this.at++, this.next = 0) for (const l = this.layers[this.at]; this.next < l.strokes.length; this.next++) this.brush(l, l.strokes[this.next]);
    this.show([0, 0, this.el.width - 1, this.el.height - 1]); this.end();
  }

  skip() { if (this.ready) this.jump(); else { this.playing = false; this.finish = true; this.tell({ state: 'waiting' }); } }

  end() { this.playing = false; this.done = true; this.tell({ state: 'done', tubes: this.used.size }); this.recorder?.stop(); }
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
      this.done = false; this.rewind(); rec.start(500); this.playing = true; this.tell({ state: 'playing' });
    });
  }
}
