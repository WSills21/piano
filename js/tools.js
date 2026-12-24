// Metronome and tuner that work without opening a piece.
import { h, icon, iconBtn, sheet, fail } from './ui.js';
import { Metronome, Tone, audio, micMode } from './player.js';
import { detectPitch, noteFreq, nearest, NAMES } from './pitch.js';

// Keeps the screen on while a tool is open, and stops it when the app is hidden or the sheet closes.
function session(d, stop) {
  let lock; const wake = () => { if (!document.hidden) navigator.wakeLock?.request('screen').then(l => { if (d.open) lock = l; else l.release(); }, () => {}); };
  const vis = () => document.hidden ? stop() : wake();
  document.addEventListener('visibilitychange', vis); wake();
  d.addEventListener('close', () => { document.removeEventListener('visibilitychange', vis); stop(); lock?.release().catch(() => {}); });
}
const num = (k, def, lo, hi) => { const v = Number(localStorage[k]); return v >= lo && v <= hi ? v : def; };

export function metronomeSheet() {
  const m = new Metronome(num('metroBpm', 80, 20, 240), num('metroBeats', 4, 1, 12));
  const big = h('output', { class: 'big' }), slider = h('input', { type: 'range', min: 20, max: 240, 'aria-label': 'Tempo in beats per minute', oninput: e => set(+e.target.value) });
  const dots = h('div', { class: 'beats', 'aria-hidden': 'true' }), go = h('button', { class: 'btn primary wide', type: 'button', onclick: () => { m.on ? stop() : (m.start(), label()); } });
  const set = v => { m.bpm = Math.max(20, Math.min(240, Math.round(v))); localStorage.metroBpm = big.textContent = slider.value = m.bpm; };
  const label = () => go.replaceChildren(icon(m.on ? 'pause' : 'play'), m.on ? 'Stop' : 'Start');
  const draw = () => dots.replaceChildren(...Array.from({ length: m.beats }, (_, i) => h('i', { class: i === 0 && m.beats > 1 ? 'first' : '' })));
  const stop = () => { m.stop(); label(); [...dots.children].forEach(x => x.classList.remove('on')); };
  m.onbeat = i => [...dots.children].forEach((x, k) => x.classList.toggle('on', k === i));
  let taps = [];
  const tap = () => { const t = performance.now(); if (t - taps.at(-1) > 2500) taps = []; taps.push(t); taps = taps.slice(-6); if (taps.length > 1) set(60000 * (taps.length - 1) / (t - taps[0])); };
  const d = sheet('Metronome', dots, h('div', { class: 'readout' }, big, h('span', {}, 'beats per minute')),
    h('div', { class: 'tempo full-width' }, iconBtn('minus', 'Slower', () => set(m.bpm - 1)), slider, iconBtn('plus', 'Faster', () => set(m.bpm + 1))),
    h('div', { class: 'setting' }, h('label', { class: 'field' }, 'Beats in a measure', h('select', { onchange: e => { m.beats = localStorage.metroBeats = +e.target.value; m.n = 0; draw(); } }, Array.from({ length: 12 }, (_, i) => h('option', { value: i + 1, selected: i + 1 === m.beats }, i + 1)))),
      h('button', { class: 'btn', type: 'button', onclick: tap }, 'Tap tempo')), go);
  set(m.bpm); draw(); label(); session(d, stop);
}

export function tunerSheet() {
  let a4 = num('a4', 440, 415, 466), octave = 4, note = 9, mic = null, timer, recent = [], quiet = 0, asked = 0;
  const tone = new Tone(), midi = () => 12 * (octave + 1) + note;
  const noteBtns = NAMES.map((n, i) => h('button', { type: 'button', onclick: () => { if (tone.on && note === i) tone.stop(); else { note = i; stopMic(); tone.play(noteFreq(midi(), a4)); } draw(); } }, n));
  const playing = h('p', { class: 'status', role: 'status' }), oct = h('output', {}), ref = h('output', {});
  const name = h('div', { class: 'big' }), needle = h('i'), meter = h('div', { class: 'meter', 'aria-hidden': 'true' }, h('b'), needle), verdict = h('p', { class: 'status', role: 'status' }), listen = h('button', { class: 'btn primary wide', type: 'button', onclick: () => { mic || asked ? stopMic() : startMic().catch(micFail); draw(); } });
  const retune = () => { if (tone.on) tone.play(noteFreq(midi(), a4)); draw(); };
  function draw() {
    noteBtns.forEach((b, i) => b.setAttribute('aria-pressed', String(tone.on && note === i)));
    oct.textContent = octave; ref.textContent = `${a4} Hz`;
    playing.textContent = tone.on ? `Playing ${NAMES[note]}${octave}, ${noteFreq(midi(), a4).toFixed(1)} Hz. Tap it again to stop.` : 'Tap a note to hear it. Middle C is C in octave 4.';
    listen.textContent = mic || asked ? 'Stop listening' : 'Start listening';
    if (!mic) { name.textContent = '–'; needle.style.left = '50%'; meter.classList.remove('good'); verdict.textContent = 'Play one note at a time near the iPad. Sound is checked on this device and never recorded.'; }
  }
  function micFail(e) { stopMic(); draw(); fail(new Error(e.name === 'NotAllowedError' ? 'The microphone is turned off for this app. Allow it in Settings, then try again.' : e.name === 'NotFoundError' ? 'No microphone was found.' : 'The microphone could not start. Close other apps that use it and try again.')); }
  async function startMic() {
    if (!navigator.mediaDevices) throw new Error('unavailable');
    tone.stop(); const token = asked = performance.now(); micMode(true);
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
    if (asked !== token) { stream.getTracks().forEach(t => t.stop()); return; }     // stopped while the permission question was open
    const ctx = audio(), src = ctx.createMediaStreamSource(stream), an = ctx.createAnalyser(); an.fftSize = 8192; src.connect(an);
    mic = { stream, src }; recent = []; quiet = 0; const buf = new Float32Array(an.fftSize);
    draw(); name.textContent = '…'; verdict.textContent = 'Listening';
    stream.getTracks()[0].addEventListener('ended', () => { if (mic?.stream === stream) { stopMic(); draw(); } });
    timer = setInterval(() => {
      an.getFloatTimeDomainData(buf); const p = detectPitch(buf, ctx.sampleRate);
      if (!p) { if (++quiet > 12) { recent = []; verdict.textContent = 'Listening'; meter.classList.remove('good'); } return; }
      quiet = 0; if (recent.length && Math.abs(1200 * Math.log2(p.freq / recent.at(-1))) > 60) recent = [];
      recent.push(p.freq); recent = recent.slice(-5); if (recent.length < 2) return;
      const f = [...recent].sort((a, b) => a - b)[recent.length >> 1], n = nearest(f, a4), c = Math.round(n.cents), ok = Math.abs(c) <= 5;
      name.replaceChildren(n.name, h('small', {}, n.octave)); needle.style.left = `${50 + n.cents}%`; meter.classList.toggle('good', ok);
      verdict.textContent = `${ok ? 'In tune' : `${Math.abs(c)} cents ${c < 0 ? 'flat' : 'sharp'}`}, ${f.toFixed(1)} Hz`;
    }, 110);
  }
  function stopMic() { clearInterval(timer); if (mic || asked) micMode(false); asked = 0; mic?.stream.getTracks().forEach(t => t.stop()); mic?.src.disconnect(); mic = null; }
  const step = (label, out, down, up) => h('div', { class: 'setting' }, h('span', {}, label), h('div', { class: 'stepper' }, down, out, up));
  const d = sheet('Tuner', h('h3', {}, 'Check your note'), h('div', { class: 'readout' }, name), meter, verdict, listen,
    h('h3', {}, 'Play a note'), h('div', { class: 'notes', role: 'group', 'aria-label': 'Notes' }, noteBtns), playing,
    step('Octave', oct, iconBtn('minus', 'Lower octave', () => { octave = Math.max(1, octave - 1); retune(); }), iconBtn('plus', 'Higher octave', () => { octave = Math.min(7, octave + 1); retune(); })),
    step('Reference A', ref, iconBtn('minus', 'Lower reference pitch', () => { localStorage.a4 = a4 = Math.max(415, a4 - 1); retune(); }), iconBtn('plus', 'Higher reference pitch', () => { localStorage.a4 = a4 = Math.min(466, a4 + 1); retune(); })));
  draw(); session(d, () => { tone.stop(); stopMic(); draw(); });
}
