import { h, icon, iconBtn, toast, fail, sheet, confirmSheet } from './ui.js';
import { engine } from './engine.js';
import * as db from './db.js';
import { Player, Metronome } from './player.js';
import { Ink, scoreFrame, scanFrame } from './ink.js';

const root = document.getElementById('reader');
let R = null;                                   // the open piece

let lock = null;
async function keepAwake() { try { if (R && !document.hidden && 'wakeLock' in navigator && (!lock || lock.released)) lock = await navigator.wakeLock.request('screen'); } catch {} }
document.addEventListener('visibilitychange', () => { if (document.hidden) { R?.player?.pause(); R?.metro?.stop(); R?.sync?.(); } else keepAwake(); });

// opts: { piece, load(), saveInfo(patch), queue: {name, items, index}, go(index), onclose() }
export async function openReader(opts) {
  close(false);
  const { piece } = opts, isScan = piece.kind === 'scan';
  const r = R = { ...opts, isScan, page: 0, pages: [], transpose: piece.transpose ?? 0, urls: [], marking: false };
  root.hidden = false; document.body.classList.add('reading');
  const pageEl = h('div', { class: 'pages' }), stage = h('div', { class: 'stage' }, pageEl, h('div', { class: 'loading', role: 'status' }, 'Opening music'));
  const top = h('div', { class: 'bar top' }), bottom = h('div', { class: 'bar bottom' });
  Object.assign(r, { stage, pageEl, top, bottom });
  root.replaceChildren(top, stage, bottom);
  drawTop(r);
  keepAwake();
  try {
    const [file, strokes] = await Promise.all([opts.load(), db.get('ink', piece.id)]);
    if (R !== r) return;
    r.file = file;
    r.ink = new Ink(strokes ?? [], s => db.put('ink', piece.id, s).catch(fail)); r.ink.onchange = () => r.marking && drawPalette(r);
    r.ink.onmiss = () => toast('Tap right on a note to give it a finger number.');
    if (isScan) {
      r.metro = new Metronome(piece.bpm ?? 80, piece.beats ?? 4);
      r.urls = file.pages.map(p => URL.createObjectURL(new Blob([p.buf], { type: 'image/jpeg' })));
      r.count = r.urls.length;
    }
    await relayout(r); if (R !== r) return;
    r.sync = () => r.marking ? drawPalette(r) : drawTransport(r); r.sync();
    let w = stage.clientWidth, hh = stage.clientHeight, timer;
    r.ro = new ResizeObserver(() => {
      if (stage.clientWidth === w && stage.clientHeight === hh) return;
      w = stage.clientWidth; hh = stage.clientHeight; clearTimeout(timer);
      timer = setTimeout(() => R === r && relayout(r).catch(fail), 150);
    });
    r.ro.observe(stage);
    gestures(r);
  } catch (e) { if (R === r) { fail(e); close(); } }
}
export function close(notify = true) {
  if (!R) return; const r = R; R = null;
  r.player?.pause(); r.metro?.stop(); r.ro?.disconnect(); r.urls.forEach(u => URL.revokeObjectURL(u));
  lock?.release?.().catch(() => {}); lock = null;
  root.hidden = true; root.replaceChildren(); document.body.classList.remove('reading');
  if (notify) r.onclose();
}

const showFingers = () => localStorage.fingers !== 'off';
const noteSize = () => Number(localStorage.noteSize) || 52;

/* ---------- layout ---------- */
async function relayout(r) {
  const W = r.stage.clientWidth, H = r.stage.clientHeight;
  if (r.isScan) { r.per = W > H * 1.15 && r.count > 1 ? 2 : 1; r.page -= r.page % r.per; show(r); r.stage.classList.add('ready'); return; }
  const token = r.token = Symbol(), keep = r.player ? currentMeasure(r) : 0, wasPlaying = r.player?.playing;
  if (wasPlaying) r.player.pause();
  const pos = r.player?.pos ?? 0;
  const res = await engine('layout', { xml: r.file.xml, width: W, height: H, scale: noteSize(), transpose: r.transpose });
  if (R !== r || r.token !== token) return;
  const parser = new DOMParser();
  r.pages = res.pages.map(s => document.importNode(parser.parseFromString(s, 'image/svg+xml').documentElement, true));
  r.count = r.pages.length; r.per = 1;
  r.measures = []; const byId = new Map(), staffOf = new Map(); r.els = new Map();
  r.pages.forEach((svg, pg) => {
    svg.setAttribute('width', W); svg.setAttribute('height', H);
    svg.querySelectorAll('g.measure').forEach(el => {
      byId.set(el.id, r.measures.length); r.measures.push({ el, pg, n: el.dataset.n });
      el.querySelectorAll('g.staff').forEach(s => s.querySelectorAll('g.note').forEach(n => { staffOf.set(n.id, Number(s.dataset.n)); r.els.set(n.id, n); }));
    });
  });
  buildPlayer(r, res, byId, staffOf, pos);
  r.page = r.measures[keep]?.pg ?? 0;
  show(r); r.stage.classList.add('ready');
  if (r.sync) r.sync();
}

function buildPlayer(r, { timemap, midi }, byId, staffOf, pos) {
  const strip = id => id.replace(/-rend\d+$/, ''), notes = [], spans = [], end = timemap.at(-1).tstamp;
  const starts = new Map();
  for (const e of timemap) {
    if (e.measureOn) spans.push({ m: byId.get(strip(e.measureOn)) ?? 0, t: e.tstamp, q: e.qstamp });
    for (const id of e.on ?? []) { const b = strip(id), [pitch, dur] = midi[b]; const n = { t: e.tstamp, dur, pitch, staff: staffOf.get(b) ?? 1, id: b }; notes.push(n); starts.set(id, n); }
    for (const id of e.off ?? []) { const n = starts.get(id); if (n) n.dur = e.tstamp - n.t; }
  }
  const lastQ = timemap.at(-1).qstamp;
  spans.forEach((s, i) => { s.end = spans[i + 1]?.t ?? end; s.qe = spans[i + 1]?.q ?? lastQ; });
  const [, b, bt] = r.file.xml.match(/<beats>\s*(\d+)[\s\S]*?<beat-type>\s*(\d+)/) ?? [0, 4, 4];
  const unit = +bt === 8 && b % 3 === 0 ? 1.5 : 4 / bt, ticks = [];
  spans.forEach((s, i) => {
    const len = s.qe - s.q, pickup = i === 0 && spans[1] && len < spans[1].qe - spans[1].q - .01;
    for (let k = pickup ? len % unit : 0; k < len - .01; k += unit) ticks.push({ t: s.t + (s.end - s.t) * k / len, strong: k < .01 && !pickup });
  });
  const bpm = Math.round(timemap.find(e => e.tempo)?.tempo ?? 100), old = r.player;
  r.baseBpm = bpm; r.bpm ??= r.piece.tempo ?? bpm; r.spans = spans; r.unitMs = spans[0] ? (spans.at(-1).end - spans.at(-1).t) / Math.max(1, Math.round((spans.at(-1).qe - spans.at(-1).q) / unit)) : 600;
  r.beats = Math.max(1, Math.round(b * 4 / bt / unit));
  r.player = new Player({ notes, ticks, end, onframe: t => follow(r, t), onstop: done => { if (R !== r) return; if (done) { light(r, []); placeCursor(r, 0); turnTo(r, 0); } r.sync?.(); } });
  r.metro ??= new Metronome(clickBpm(r), r.beats);      // for "Click only"
  r.player.pos = Math.min(pos, end); r.player.rate = r.bpm / bpm;
  if (old) { r.player.hand = old.hand; r.player.metronome = old.metronome; }
  setLoop(r, r.loopRange);
}
// Clicks per minute. Differs from the marked tempo in meters like 6/8, where a beat is a dotted quarter.
const clickBpm = r => 60000 / r.unitMs * r.bpm / r.baseBpm;
const spanAt = (r, t) => { let i = r.spans.length - 1; while (i > 0 && r.spans[i].t > t + 1) i--; return i; };
const currentMeasure = r => r.player?.playing || r.measures[r.spans[spanAt(r, r.player.pos)]?.m]?.pg === r.page ? r.spans[spanAt(r, r.player.now)].m : Math.max(0, r.measures.findIndex(m => m.pg === r.page));

function show(r) {
  r.ink.detach();
  const W = r.stage.clientWidth, H = r.stage.clientHeight;
  if (r.isScan) {
    r.pageEl.replaceChildren(...r.urls.slice(r.page, r.page + r.per).map((u, i) => {
      const p = r.file.pages[r.page + i], k = Math.min((W / r.per - 8) / p.w, H / p.h), w = p.w * k;
      const el = h('div', { class: 'page scan', style: `width:${w}px;height:${p.h * k}px` }, h('img', { src: u, alt: `Page ${r.page + i + 1}`, draggable: false }));
      r.ink.attach(el, scanFrame(r.page + i, w)); return el;
    }));
  } else {
    const el = h('div', { class: 'page', style: `width:${W}px;height:${H}px` });
    r.cursor = h('div', { class: 'cursor' }); r.loopEl = h('div', { class: 'loops' });
    el.append(r.loopEl, r.cursor, r.pages[r.page]); r.pageEl.replaceChildren(el);
    const o = el.getBoundingClientRect(), notes = [], printed = new Map([...el.querySelectorAll('g.fing[data-startid]')].map(f => [f.dataset.startid.replace('#', ''), f])); r.boxes = [];
    r.measures.forEach((m, i) => {
      if (m.pg !== r.page) return;
      const staves = [...m.el.querySelectorAll('g.staff')], lines = s => [...s.children].filter(c => c.tagName === 'path').map(c => c.getBoundingClientRect());
      const a = lines(staves[0]), z = lines(staves.at(-1)); if (!a.length) return;
      r.boxes.push({ i, x: a[0].left - o.left, y: a[0].top - o.top, w: a[0].width, h: Math.max(8, a.at(-1).top - a[0].top), bottom: z.at(-1).bottom - o.top, staves: staves.map(s => (lines(s).at(-1)?.bottom ?? z.at(-1).bottom) - o.top) });
      staves.forEach((s, j) => s.querySelectorAll('g.note').forEach((n, k) => { const q = (n.querySelector('g.notehead') ?? n).getBoundingClientRect(); notes.push({ m: i, s: j, k, el: n, x: q.left - o.left + q.width / 2, y: q.top - o.top + q.height / 2, printed: printed.get(n.id) }); }));
    });
    r.ink.attach(el, scoreFrame(r.boxes, notes, o));
    placeCursor(r, r.player.now); drawLoop(r);
  }
  r.stage.classList.toggle('no-fingers', !showFingers());
  r.stage.classList.toggle('marking', r.marking); r.ink.active = r.marking;
  drawPager(r);
}

/* ---------- pages ---------- */
function turnTo(r, p) { if (p < 0 || p >= r.count || p === r.page) return; r.page = p; show(r); }
function turn(r, dir) {
  const p = r.page + dir * r.per;
  if (p >= 0 && p < r.count) { turnTo(r, p); return; }
  if (r.queue?.items[r.queue.index + dir]) r.go(r.queue.index + dir);
}
const canTurn = (r, d) => { const p = r.page + d * r.per; return (p >= 0 && p < r.count) || !!r.queue?.items[r.queue.index + d]; };

function gestures(r) {
  let start = null;
  r.stage.addEventListener('pointerdown', e => { start = r.marking || !e.isPrimary ? null : { x: e.clientX, y: e.clientY, t: e.timeStamp }; });
  r.stage.addEventListener('pointercancel', () => { start = null; });
  r.stage.addEventListener('pointerup', e => {
    if (!start || r.marking || !e.isPrimary) return;
    const dx = e.clientX - start.x, dy = e.clientY - start.y; start = null;
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) return turn(r, dx < 0 ? 1 : -1);
    if (Math.hypot(dx, dy) > 14) return;
    const b = r.stage.getBoundingClientRect(), x = e.clientX - b.left, y = e.clientY - b.top, edge = b.width * .16;
    if (x < edge && canTurn(r, -1)) return turn(r, -1);
    if (x > b.width - edge && canTurn(r, 1)) return turn(r, 1);
    if (r.isScan) return;
    const hit = r.boxes.find(q => x >= q.x && x <= q.x + q.w && y >= q.y - q.h && y <= q.bottom + q.h);
    if (hit) { const s = r.spans.find(s => s.m === hit.i); if (s) seek(r, s.t); }
  });
}
// Bluetooth pedals act as keyboards and send one of these keys.
document.addEventListener('keydown', e => {
  const r = R; if (!r?.sync || document.querySelector('dialog[open]') || e.target.matches?.('input,select,textarea')) return;
  const d = { ArrowRight: 1, ArrowDown: 1, PageDown: 1, Enter: 1, ArrowLeft: -1, ArrowUp: -1, PageUp: -1 }[e.key];
  if (e.key === 'Enter' && e.target.matches?.('button')) return;
  if (d) { e.preventDefault(); turn(r, d); } else if (e.key === ' ') { e.preventDefault(); if (!e.repeat) toggle(r); } else if (e.key === 'Escape') close();
});

/* ---------- playback ---------- */
function seek(r, t) { const was = r.player.playing; if (was) r.player.pause(); r.player.pos = t; light(r, []); placeCursor(r, t); if (was) start(r); }
function start(r) {
  const p = r.player; r.lit = [];
  let count = [];
  if (p.metronome) count = Array.from({ length: r.beats }, (_, i) => ({ gap: r.unitMs, strong: i === 0 }));
  p.play(count); r.sync();
}
function toggle(r) {
  if (r.isScan || r.clickOnly) { r.metro.on ? r.metro.stop() : r.metro.start(); r.sync(); return; }
  if (r.player.playing) r.player.pause();
  else {
    // Start from the page being looked at.
    const here = r.measures[r.spans[spanAt(r, r.player.pos)].m]?.pg;
    if (!r.loopRange && here !== r.page) r.player.pos = r.spans.find(s => r.measures[s.m].pg === r.page)?.t ?? 0;
    start(r);
  }
}
function follow(r, t) {
  if (R !== r) return;
  const m = r.spans[spanAt(r, t)].m, pg = r.measures[m].pg;
  if (pg !== r.page && !r.marking) turnTo(r, pg);
  placeCursor(r, t);
  light(r, r.player.notes.filter(n => n.t <= t + 1 && n.t + n.dur > t + 15 && (!r.player.hand || n.staff === r.player.hand)).map(n => r.els.get(n.id)));
}
function light(r, els) { for (const e of r.lit ?? []) if (!els.includes(e)) e?.classList.remove('on'); for (const e of els) e?.classList.add('on'); r.lit = els; }
function placeCursor(r, t) {
  const m = r.spans[spanAt(r, t)]?.m, b = r.boxes?.find(b => b.i === m); if (!r.cursor) return;
  r.cursor.hidden = !b; if (b) r.cursor.style.cssText = `left:${b.x}px;top:${b.y - b.h * .7}px;width:${b.w}px;height:${b.bottom - b.y + b.h * 1.4}px`;
}
function setLoop(r, range) {
  r.loopRange = range ?? null; const p = r.player;
  if (!range) p.loop = null;
  else {
    const a = r.spans.findIndex(s => s.m === range[0]); let b = a;
    while (b < r.spans.length - 1 && r.spans[b].m < range[1] && r.spans[b + 1].m > r.spans[b].m) b++;
    p.loop = [r.spans[a].t, r.spans[b].end];
  }
  if (r.loopEl) drawLoop(r);
}
function drawLoop(r) {
  r.loopEl.replaceChildren(...(r.loopRange ? r.boxes.filter(b => b.i >= r.loopRange[0] && b.i <= r.loopRange[1]) : []).map(b => h('div', { style: `left:${b.x}px;top:${b.y - b.h * .9}px;width:${b.w}px;height:${b.bottom - b.y + b.h * 1.8}px` })));
}
function setBpm(r, v) {
  v = Math.max(20, Math.min(240, Math.round(v)));
  if (r.isScan) { r.metro.bpm = v; r.saveInfo({ bpm: v }); } else { r.bpm = v; r.metro.bpm = clickBpm(r); r.player.setRate(v / r.baseBpm); r.saveInfo({ tempo: v }); }
  return v;
}

// "Click only" is a steady metronome: it never moves the page and runs until stopped.
function setMode(r, hand) {
  const p = r.player, was = p.playing || r.metro.on, only = hand === 'click';
  if (only !== !!r.clickOnly) {
    p.pause(); r.metro.stop(); r.clickOnly = only; light(r, []);
    r.stage.classList.toggle('click-only', only);
    if (!only) p.hand = hand;
    if (was) toggle(r);
  } else if (!only) p.hand = hand;
  drawTransport(r);
}

/* ---------- controls ---------- */
function drawTop(r) {
  const p = r.piece, fav = iconBtn('heart', 'Favorite', () => { p.fav = !p.fav; fav.classList.toggle('faved', p.fav); fav.setAttribute('aria-pressed', !!p.fav); r.saveInfo({ fav: p.fav }); }, { class: 'ib' + (p.fav ? ' faved' : ''), 'aria-pressed': String(!!p.fav) });
  r.pager = h('div', { class: 'pager' });
  r.top.replaceChildren(...[iconBtn('back', 'Back to library', () => close()),
    h('div', { class: 'who' }, h('strong', {}, p.title), h('span', {}, r.queue ? `${r.queue.name}, ${r.queue.index + 1} of ${r.queue.items.length}` : p.composer)),
    r.pager,
    r.isScan ? null : h('button', { class: 'btn quiet', type: 'button', onclick: () => settings(r) }, 'Display'),
    fav, iconBtn('pen', 'Mark up the music', () => setMarking(r, !r.marking))].filter(Boolean));
}
function drawPager(r) {
  const last = Math.min(r.count, r.page + r.per);
  r.pager.replaceChildren(...(r.count > r.per || r.queue ? [iconBtn('back', 'Previous page', () => turn(r, -1), { disabled: !canTurn(r, -1) }),
    h('span', {}, `${r.page + 1}${last > r.page + 1 ? '–' + last : ''} / ${r.count}`), iconBtn('next', 'Next page', () => turn(r, 1), { disabled: !canTurn(r, 1) })] : []));
}
function tempoBox(r, value) {
  const val = h('output', {}, value), set = v => { val.textContent = slider.value = setBpm(r, v); };
  const slider = h('input', { type: 'range', min: 20, max: 240, value, 'aria-label': 'Tempo in beats per minute', oninput: e => set(+e.target.value) });
  const cur = () => r.isScan ? r.metro.bpm : r.bpm;
  return h('div', { class: 'tempo' }, iconBtn('minus', 'Slower', () => set(cur() - 4)), slider, iconBtn('plus', 'Faster', () => set(cur() + 4)), h('span', { class: 'bpm' }, val, ' bpm'));
}
function drawTransport(r) {
  if (r.isScan) {
    const m = r.metro;
    r.bottom.replaceChildren(h('button', { class: 'play line', type: 'button', 'aria-label': m.on ? 'Stop metronome' : 'Start metronome', onclick: () => toggle(r) }, icon(m.on ? 'pause' : 'metro')), tempoBox(r, m.bpm),
      h('label', { class: 'field' }, 'Beats', h('select', { onchange: e => { m.beats = +e.target.value; m.n = 0; r.saveInfo({ beats: m.beats }); } }, [1, 2, 3, 4, 5, 6].map(n => h('option', { value: n, selected: n === m.beats }, n)))));
    return;
  }
  const p = r.player, only = !!r.clickOnly, on = only ? r.metro.on : p.playing;
  r.bottom.replaceChildren(
    iconBtn('rewind', 'Back to the start', () => { seek(r, p.loop ? p.loop[0] : 0); turnTo(r, r.measures[r.spans[spanAt(r, p.pos)].m].pg); }, { disabled: only }),
    h('button', { class: 'play', type: 'button', 'aria-label': on ? 'Pause' : 'Play', onclick: () => toggle(r) }, icon(on ? 'pause' : 'play')),
    tempoBox(r, r.bpm),
    h('div', { class: 'seg', role: 'group', 'aria-label': 'What the app plays' }, [[2, 'Left'], [0, 'Both'], [1, 'Right'], ['click', 'Click only']].map(([v, t]) =>
      h('button', { type: 'button', 'aria-pressed': String(only ? v === 'click' : p.hand === v), onclick: () => setMode(r, v) }, t))),
    h('button', { type: 'button', class: 'btn quiet', 'aria-label': 'Click along with the notes', title: 'Click along with the notes', disabled: only, 'aria-pressed': String(p.metronome), onclick: () => { p.metronome = !p.metronome; drawTransport(r); } }, icon('metro'), h('span', {}, 'Click')),
    h('button', { type: 'button', class: 'btn quiet', 'aria-label': r.loopRange ? 'Change loop' : 'Loop a section', title: 'Loop a section', disabled: only, 'aria-pressed': String(!!r.loopRange), onclick: () => loopSheet(r) }, icon('loop'), h('span', {}, r.loopRange ? `${r.measures[r.loopRange[0]].n}–${r.measures[r.loopRange[1]].n}` : 'Loop')));
}
function loopSheet(r) {
  const opts = sel => r.measures.map((m, i) => h('option', { value: i, selected: i === sel }, m.n)), cur = currentMeasure(r);
  const [a0, b0] = r.loopRange ?? [cur, Math.min(cur + 3, r.measures.length - 1)], a = h('select', {}, opts(a0)), b = h('select', {}, opts(b0));
  const apply = range => { const was = r.player.playing; if (was) r.player.pause(); setLoop(r, range); if (range) { r.player.pos = r.player.loop[0]; turnTo(r, r.measures[range[0]].pg); placeCursor(r, r.player.pos); } d.close(); if (was) start(r); else drawTransport(r); };
  const d = sheet('Loop a section', h('div', { class: 'row' }, h('label', { class: 'field' }, 'From measure', a), h('label', { class: 'field' }, 'to', b)),
    h('div', { class: 'row end' }, r.loopRange ? h('button', { class: 'btn', onclick: () => apply(null) }, 'Turn off loop') : null,
      h('button', { class: 'btn primary', onclick: () => apply([Math.min(+a.value, +b.value), Math.max(+a.value, +b.value)]) }, 'Loop these measures')));
}
function settings(r) {
  const run = () => relayout(r).catch(fail);
  const size = h('output', {}, noteSize()), key = h('output', {}), keyText = () => { const t = r.transpose; key.textContent = t ? `${Math.abs(t)} half step${Math.abs(t) > 1 ? 's' : ''} ${t > 0 ? 'higher' : 'lower'}` : 'Original key'; };
  const resize = d => { localStorage.noteSize = Math.max(30, Math.min(100, noteSize() + d)); size.textContent = noteSize(); run(); };
  const shift = d => { r.transpose = d === 0 ? 0 : Math.max(-11, Math.min(11, r.transpose + d)); keyText(); r.saveInfo({ transpose: r.transpose }); run(); };
  keyText();
  sheet('Display',
    h('label', { class: 'setting' }, h('span', {}, 'Printed finger numbers'), h('input', { type: 'checkbox', class: 'switch', role: 'switch', checked: showFingers(), onchange: e => {
      localStorage.fingers = e.target.checked ? 'on' : 'off'; r.stage.classList.toggle('no-fingers', !e.target.checked);
    } })),
    h('div', { class: 'setting' }, h('span', {}, 'Note size'), h('div', { class: 'stepper' }, iconBtn('minus', 'Smaller notes', () => resize(-6)), size, iconBtn('plus', 'Larger notes', () => resize(6)))),
    h('div', { class: 'setting' }, h('span', {}, 'Key'), h('div', { class: 'stepper wide' }, iconBtn('minus', 'Down a half step', () => shift(-1)), key, iconBtn('plus', 'Up a half step', () => shift(1)))),
    h('p', { class: 'note' }, 'Finger numbers stay the same when you change key, so check that they still suit your hand.'),
    h('div', { class: 'row end' }, h('button', { class: 'btn', onclick: () => shift(0) }, 'Original key')));
}
function setMarking(r, on) {
  if (!r.sync) return;
  r.marking = on; r.ink.active = on; r.stage.classList.toggle('marking', on); r.sync();
}
function drawPalette(r) {
  const k = r.ink, pick = t => { if (typeof t === 'number' && typeof k.tool !== 'number') toast(r.isScan ? 'Tap the page where you want the number. Tap it again to remove it.' : 'Tap a note to number it. Tap it again to remove the number.'); k.tool = t; drawPalette(r); };
  r.bottom.replaceChildren(
    h('div', { class: 'swatches', role: 'group', 'aria-label': 'Pen' }, [['pencil', 'Pencil'], ['red', 'Red pen'], ['blue', 'Blue pen'], ['highlight', 'Highlighter']].map(([c, t]) =>
      h('button', { type: 'button', class: 'sw ' + c, 'aria-label': t, title: t, 'aria-pressed': String(k.tool === c), onclick: () => pick(c) }))),
    h('div', { class: 'seg fingers', role: 'group', 'aria-label': 'Finger number' }, [1, 2, 3, 4, 5].map(n => h('button', { type: 'button', 'aria-label': `Finger ${n}`, title: `Finger ${n}`, 'aria-pressed': String(k.tool === n), onclick: () => pick(n) }, n))),
    h('button', { type: 'button', class: 'btn quiet', 'aria-label': 'Eraser', title: 'Eraser', 'aria-pressed': String(k.tool === 'erase'), onclick: () => pick('erase') }, icon('erase'), h('span', {}, 'Eraser')),
    h('button', { type: 'button', class: 'btn quiet', 'aria-label': 'Undo', title: 'Undo', disabled: !k.undoList.length, onclick: () => k.undo() }, icon('undo'), h('span', {}, 'Undo')),
    h('button', { type: 'button', class: 'btn quiet', disabled: !k.strokes.length, onclick: async () => { if (await confirmSheet('Erase all markings?', 'This clears every mark on this piece. You can undo it until you close the piece.', 'Erase all')) k.clear(); } }, 'Erase all'),
    h('button', { type: 'button', class: 'btn primary push', onclick: () => setMarking(r, false) }, 'Done'));
}
