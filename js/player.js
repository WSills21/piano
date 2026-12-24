// Piano playback and metronome. Time is kept in "score milliseconds";
// `rate` converts that to real time so the tempo can change while playing.
let ctx, out;
const bufs = new Map();

export function audio() {
  if (!ctx) {
    try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch {}   // sound even with the iPad muted
    ctx = new AudioContext({ latencyHint: 'interactive' });
    out = ctx.createDynamicsCompressor(); out.threshold.value = -14; out.ratio.value = 4; out.connect(ctx.destination);
  }
  if (ctx.state !== 'running') ctx.resume().catch(() => {});
  return ctx;
}

// A struck-string tone: slightly stretched harmonics that die away at different speeds.
function pianoBuffer(pitch) {
  if (bufs.has(pitch)) return bufs.get(pitch);
  const sr = 32000, f0 = 440 * 2 ** ((pitch - 69) / 12), secs = Math.max(1.6, Math.min(5, 5 - (pitch - 48) * 0.06)), n = Math.floor(sr * secs);
  const buf = ctx.createBuffer(1, n, sr), d = buf.getChannelData(0), life = 2.6 * 2 ** (-(pitch - 60) / 22);
  for (let k = 1; k <= 16; k++) {
    const f = f0 * k * Math.sqrt(1 + 0.00035 * k * k);
    if (f > 11000) break;
    const a = Math.abs(Math.sin(Math.PI * k / 7.3)) / k ** 1.25 * Math.exp(-f / 5200);
    for (const [det, share] of [[-0.35, 0.55], [0.4, 0.45]]) {
      const w = 2 * Math.PI * (f + det * k ** 0.5 * 0.5) / sr, decay = Math.exp(-1 / (sr * life / (1 + 0.38 * (k - 1))));
      const cr = Math.cos(w) * decay, ci = Math.sin(w) * decay; let x = 0, y = a * share;
      for (let i = 0; i < n; i++) { d[i] += x; const t = x * cr + y * ci; y = y * cr - x * ci; x = t; }
    }
  }
  for (let i = 0, lp = 0; i < sr * 0.03; i++) { lp += 0.18 * ((Math.random() * 2 - 1) - lp); d[i] += lp * 0.25 * Math.exp(-i / (sr * 0.006)); }
  let peak = 0; for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(d[i]));
  for (let i = 0; i < n; i++) d[i] *= Math.min(1, i / 48) * Math.min(1, (n - i) / 3000) / peak;
  bufs.set(pitch, buf); return buf;
}
function click(bus, when, strong) {
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = 'triangle'; o.frequency.value = strong ? 1760 : 1175;
  g.gain.setValueAtTime(strong ? 0.5 : 0.3, when); g.gain.exponentialRampToValueAtTime(0.001, when + 0.06);
  o.connect(g).connect(bus); o.start(when); o.stop(when + 0.07);
}

export class Player {
  // notes: {t, dur, pitch, staff, id}  ticks: {t, strong}  both sorted by t
  constructor({ notes, ticks, end, onframe, onstop }) {
    Object.assign(this, { notes, ticks, end, onframe, onstop, pos: 0, rate: 1, metronome: false, hand: 0, loop: null, playing: false });
  }
  get now() {
    if (!this.playing) return this.pos;
    return this.anchorPos + Math.max(0, ctx.currentTime - (ctx.outputLatency || 0) - this.anchorT) * this.rate * 1000;
  }
  play(countIn = []) {        // countIn: list of {gap(ms, score time), strong}
    if (this.playing) return;
    audio();
    if (this.loop && (this.pos < this.loop[0] - 1 || this.pos >= this.loop[1] - 1)) this.pos = this.loop[0];
    if (this.pos >= this.end - 1) this.pos = 0;
    this.notes.forEach(n => pianoBuffer(n.pitch));
    this.bus = ctx.createGain(); this.bus.connect(out);
    let t = ctx.currentTime + 0.12;
    for (const c of countIn) { click(this.bus, t, c.strong); t += c.gap / 1000 / this.rate; }
    this.playing = true; this.anchor(this.pos, t);
    this.timer = setInterval(() => this.pump(), 25); this.pump();
    const frame = () => { if (!this.playing) return; this.onframe(Math.max(this.now, 0)); this.raf = requestAnimationFrame(frame); };
    frame();
  }
  anchor(pos, t) {
    this.anchorPos = pos; this.anchorT = t;
    this.ni = this.notes.findIndex(n => n.t >= pos - 1); if (this.ni < 0) this.ni = this.notes.length;
    this.ti = this.ticks.findIndex(n => n.t >= pos - 1); if (this.ti < 0) this.ti = this.ticks.length;
  }
  pump() {
    if (ctx.state !== 'running') { if (ctx.state === 'interrupted') this.pause(); return; }
    const stop = this.loop ? this.loop[1] : this.end;
    const horizon = this.anchorPos + (ctx.currentTime + 0.15 - this.anchorT) * this.rate * 1000;
    const at = t => Math.max(ctx.currentTime, this.anchorT + (t - this.anchorPos) / 1000 / this.rate);
    for (let n; (n = this.notes[this.ni]) && n.t < Math.min(horizon, stop - 1); this.ni++) if (!this.hand || n.staff === this.hand) this.note(n, at(n.t));
    for (let n; (n = this.ticks[this.ti]) && n.t < Math.min(horizon, stop - 1); this.ti++) if (this.metronome) click(this.bus, at(n.t), n.strong);
    if (horizon >= stop) {
      const t = this.anchorT + (stop - this.anchorPos) / 1000 / this.rate;
      if (this.loop) { if (ctx.currentTime >= t - 0.06) { this.anchor(this.loop[0], t); this.pump(); } }
      else if (ctx.currentTime > t + 0.4) { this.pause(); this.pos = 0; this.onstop(true); }
    }
  }
  note(n, when) {
    const s = ctx.createBufferSource(), g = ctx.createGain(), len = n.dur / 1000 / this.rate;
    s.buffer = pianoBuffer(n.pitch); g.gain.setValueAtTime(n.staff === 2 ? 0.27 : 0.4, when);
    g.gain.setTargetAtTime(0, when + Math.max(0.08, len * 0.97), 0.09);
    s.connect(g).connect(this.bus); s.start(when); s.stop(when + len + 0.8);
  }
  setRate(r) {
    if (this.playing) {
      if (ctx.currentTime < this.anchorT) { this.rate = r; return; }     // still counting in
      const t = ctx.currentTime, p = this.anchorPos + (t - this.anchorT) * this.rate * 1000, { ni, ti } = this;
      this.anchorPos = p; this.anchorT = t; this.ni = ni; this.ti = ti;  // keep what is already queued
    }
    this.rate = r;
  }
  pause() {
    if (!this.playing) return;
    this.pos = Math.max(0, this.now); this.playing = false; clearInterval(this.timer); cancelAnimationFrame(this.raf);
    const b = this.bus; b.gain.setTargetAtTime(0, ctx.currentTime, 0.03); setTimeout(() => b.disconnect(), 300);
    this.onstop(false);
  }
}

// The iPad needs a different audio mode while the microphone is in use.
export function micMode(on) { audio(); try { if (navigator.audioSession) navigator.audioSession.type = on ? 'play-and-record' : 'playback'; } catch {} }

// A steady reference note. Overtones keep low notes audible on small speakers.
export class Tone {
  play(freq) {
    audio(); this.stop();
    const o = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime;
    o.setPeriodicWave(ctx.createPeriodicWave(new Float32Array(7), new Float32Array([0, 1, .5, .3, .18, .1, .06])));
    o.frequency.value = freq; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(.32, t + .04);
    o.connect(g).connect(out); o.start(); this.on = { o, g };
  }
  stop() { if (!this.on) return; const { o, g } = this.on, t = ctx.currentTime; g.gain.cancelScheduledValues(t); g.gain.setTargetAtTime(0, t, .03); o.stop(t + .25); this.on = null; }
}

// Plain metronome, for scanned music and the metronome tool.
export class Metronome {
  constructor(bpm, beats) { this.bpm = bpm; this.beats = beats; }
  start() {
    audio(); this.on = true; this.n = 0; this.t = ctx.currentTime + 0.1;
    this.bus = ctx.createGain(); this.bus.connect(out);
    this.timer = setInterval(() => {
      if (ctx.state !== 'running' || !ctx.currentTime) { this.t = ctx.currentTime + 0.1; return; }
      while (this.t < ctx.currentTime + 0.15) { const i = this.n % this.beats; click(this.bus, this.t, this.beats > 1 && i === 0); if (this.onbeat) setTimeout(() => this.on && this.onbeat(i), (this.t - ctx.currentTime) * 1000); this.n++; this.t += 60 / this.bpm; }
    }, 25);
  }
  stop() { this.on = false; clearInterval(this.timer); this.bus?.disconnect(); }
}
