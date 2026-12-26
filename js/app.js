import { h, icon, iconBtn, toast, fail, sheet, confirmSheet } from './ui.js';
import * as db from './db.js';
import { engine } from './engine.js';
import { zip, unzip } from './zip.js';
import { scanPhotos } from './scan.js';
import { openReader } from './reader.js';
import { metronomeSheet, tunerSheet } from './tools.js';

const LEVELS = { 1: 'First pieces', 2: 'Beginner', 3: 'Late beginner', 4: 'Intermediate', 5: 'Advanced' };
const $ = id => document.getElementById(id);
let catalog = [], info = new Map(), sets = new Map(), view = { type: 'all' }, query = '', sort = localStorage.sort || 'level';
const thumbs = new Map();                      // object URLs for the user's own pieces

/* ---------- data ---------- */
async function load() {
  const [c, i, s] = await Promise.all([fetch('scores/catalog.json').then(r => r.json()), db.entries('info'), db.entries('sets')]);
  catalog = c; info = new Map(i); sets = new Map(s);
}
// Built-in pieces come from the catalog; anything the user changed is laid on top.
const pieces = () => [
  ...catalog.map(c => ({ ...c, kind: 'score', builtIn: true, ...info.get(c.id) })),
  ...[...info].filter(([, v]) => v.own).map(([id, v]) => ({ ...v, id })),
];
const find = id => pieces().find(p => p.id === id);
async function saveInfo(id, patch) { const v = { ...info.get(id), ...patch }; info.set(id, v); await db.put('info', id, v); }
async function loadFile(p) {
  if (!p.builtIn) { const f = await db.get('files', p.id); if (!f) throw new Error('The music for this piece is missing from this iPad. Restore a backup to get it back.'); return f; }
  const r = await fetch(`scores/${p.id}.musicxml`); if (!r.ok) throw new Error('This piece has not finished downloading. Connect to the internet and try again.');
  return { xml: await r.text() };
}
const isNew = p => p.builtIn && !p.last && Date.now() - Date.parse(p.added) < 14 * 864e5 && catalog.some(c => c.added < p.added);

/* ---------- library ---------- */
function listed() {
  let list = pieces(); const v = view;
  if (v.type === 'set') { const ids = sets.get(v.id)?.items ?? []; list = ids.map(id => list.find(p => p.id === id)).filter(Boolean); }
  else {
    list = list.filter(p => v.type === 'hidden' ? p.hidden : !p.hidden);
    if (v.type === 'fav') list = list.filter(p => p.fav);
    if (v.type === 'recent') list = list.filter(p => p.last);
    if (v.type === 'genre') list = list.filter(p => p.genre === v.id);
    if (v.type === 'level') list = list.filter(p => p.level === v.id);
  }
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length) list = list.filter(p => { const t = [p.title, p.composer, p.genre, LEVELS[p.level], ...(p.tags ?? [])].join(' ').toLowerCase(); return words.every(w => t.includes(w)); });
  if (v.type === 'set') return list;
  if (v.type === 'recent') return list.sort((a, b) => b.last - a.last);
  const by = { title: () => 0, composer: (a, b) => (a.composer ?? '').localeCompare(b.composer ?? ''), level: (a, b) => a.level - b.level, added: (a, b) => (b.added ?? '').localeCompare(a.added ?? '') }[sort];
  return list.sort((a, b) => by(a, b) || a.title.localeCompare(b.title));
}
function viewTitle() {
  return { all: 'All music', fav: 'Favorites', recent: 'Recently played', hidden: 'Removed pieces', genre: view.id, level: LEVELS[view.id], set: sets.get(view.id)?.name }[view.type];
}
function draw() {
  const all = pieces(), shown = all.filter(p => !p.hidden), n = f => shown.filter(f).length;
  if (view.type === 'set' && !sets.has(view.id)) view = { type: 'all' };
  const item = (label, v, count) => h('button', { type: 'button', 'aria-current': view.type === v.type && view.id === v.id ? 'page' : null, onclick: () => { view = v; draw(); $('main').scrollTop = 0; } }, h('span', {}, label), h('span', { class: 'n' }, count ?? ''));
  const genres = [...new Set(shown.map(p => p.genre).filter(Boolean))].sort(), scroll = $('nav').scrollLeft;
  $('nav').replaceChildren(
    item('All music', { type: 'all' }, shown.length), item('Favorites', { type: 'fav' }, n(p => p.fav)), item('Recently played', { type: 'recent' }, n(p => p.last)),
    h('h3', {}, 'Tools'), h('button', { type: 'button', class: 'tool', onclick: metronomeSheet }, icon('metro'), 'Metronome'), h('button', { type: 'button', class: 'tool', onclick: tunerSheet }, icon('tuner'), 'Tuner'),
    h('h3', {}, 'Setlists'), ...[...sets].map(([id, s]) => item(s.name, { type: 'set', id }, s.items.filter(find).length)),
    h('button', { type: 'button', class: 'new', onclick: () => editSet() }, icon('plus'), 'New setlist'),
    h('h3', {}, 'Level'), ...Object.entries(LEVELS).filter(([l]) => n(p => p.level === +l)).map(([l, t]) => item(t, { type: 'level', id: +l }, n(p => p.level === +l))),
    h('h3', {}, 'Style'), ...genres.map(g => item(g, { type: 'genre', id: g }, n(p => p.genre === g))),
    ...(all.some(p => p.hidden) ? [h('h3', {}, 'Other'), item('Removed pieces', { type: 'hidden' }, all.filter(p => p.hidden).length)] : []));
  $('nav').scrollLeft = scroll;
  $('heading').textContent = viewTitle(); $('sort').hidden = ['set', 'recent'].includes(view.type);
  const list = listed(), inSet = view.type === 'set';
  $('setbar').replaceChildren(...(inSet ? [
    h('button', { class: 'btn primary', type: 'button', disabled: !list.length, onclick: () => play(list[0], list, 0) }, icon('play'), 'Start setlist'),
    h('button', { class: 'btn', type: 'button', onclick: () => editSet(view.id) }, 'Edit setlist')] : []));
  $('list').className = inSet ? 'list ordered' : 'list';
  $('list').replaceChildren(...list.map((p, i) => card(p, list, i)));
  $('empty').hidden = !!list.length;
  $('empty').textContent = query ? `Nothing matches "${query}".` : { fav: 'Tap the heart on a piece to keep it here.', recent: 'Pieces you open will show up here.', set: 'Choose "Edit setlist" to add pieces.' }[view.type] ?? 'No music here yet. Choose "Add music" to scan or import some.';
}
function picture(p) {
  if (p.builtIn) return `scores/${p.id}.svg`;
  if (!p.thumb) return null;
  const old = thumbs.get(p.id); if (old?.src === p.thumb) return old.url;
  if (old) URL.revokeObjectURL(old.url);
  const url = URL.createObjectURL(typeof p.thumb === 'string' ? new Blob([p.thumb], { type: 'image/svg+xml' }) : new Blob([p.thumb], { type: 'image/jpeg' }));
  thumbs.set(p.id, { src: p.thumb, url }); return url;
}
function card(p, list, i) {
  const pic = picture(p);
  return h('article', { class: 'card ' + p.kind },
    h('button', { type: 'button', class: 'open', onclick: () => play(p, view.type === 'set' ? list : null, i) },
      h('span', { class: 'incipit' }, pic ? h('img', { src: pic, alt: '', draggable: false }) : null),
      h('span', { class: 'text' }, h('span', { class: 'title' }, p.title), h('span', { class: 'by' }, p.composer || 'Unknown composer'),
        h('span', { class: 'meta' }, h('span', { class: 'dots', role: 'img', 'aria-label': `Level ${p.level} of 5` }, [1, 2, 3, 4, 5].map(l => h('i', { class: l <= p.level ? 'f' : '' }))), LEVELS[p.level],
          isNew(p) ? h('b', { class: 'tag' }, 'New') : null, p.kind === 'scan' ? h('b', { class: 'tag' }, 'Scan') : null))),
    h('div', { class: 'acts' }, iconBtn('heart', `Favorite ${p.title}`, () => saveInfo(p.id, { fav: !p.fav }).then(draw).catch(fail), { class: 'ib' + (p.fav ? ' faved' : ''), 'aria-pressed': String(!!p.fav) }),
      iconBtn('more', `Details for ${p.title}`, () => details(p.id))));
}
async function play(p, list, index) {
  try {
    saveInfo(p.id, { last: Date.now() }).catch(fail);
    await openReader({ piece: p, load: () => loadFile(p), saveInfo: patch => saveInfo(p.id, patch).catch(fail),
      queue: list ? { name: viewTitle(), items: list, index } : null, go: i => play(find(list[i].id), list, i), onclose: draw });
  } catch (e) { fail(e); }
}

/* ---------- editing ---------- */
function form(p) {
  const f = (label, el) => h('label', { class: 'field tall' }, label, el), names = [...new Set(['Classical', 'Exercise', 'Folk', 'Holiday', 'Hymn', 'Lesson', 'Original', 'Pop', ...pieces().map(x => x.genre).filter(Boolean)])].sort();
  const title = h('input', { type: 'text', value: p.title ?? '', required: true, autocomplete: 'off' }), composer = h('input', { type: 'text', value: p.composer ?? '', autocomplete: 'off' });
  const genre = h('input', { type: 'text', value: p.genre ?? '', list: 'genres', autocomplete: 'off' }), level = h('select', {}, Object.entries(LEVELS).map(([l, t]) => h('option', { value: l, selected: +l === (p.level ?? 2) }, t)));
  const tags = h('input', { type: 'text', value: (p.tags ?? []).join(', '), placeholder: 'For example: left hand, warm-up', autocomplete: 'off' });
  return { el: h('div', { class: 'form' }, f('Title', title), f('Composer', composer), h('div', { class: 'two' }, f('Level', level), f('Style', genre)), f('Tags, separated by commas', tags), h('datalist', { id: 'genres' }, names.map(n => h('option', { value: n })))),
    read() { const t = title.value.trim(); if (!t) { title.focus(); throw new Error('Give the piece a title.'); } return { title: t, composer: composer.value.trim(), genre: genre.value.trim(), level: +level.value, tags: tags.value.split(',').map(s => s.trim()).filter(Boolean) }; } };
}
function details(id) {
  const p = find(id), f = form(p);
  const setBoxes = [...sets].map(([sid, s]) => h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: s.items.includes(id), onchange: e => { s.items = s.items.filter(x => x !== id); if (e.target.checked) s.items.push(id); db.put('sets', sid, s).then(draw).catch(fail); } }), s.name));
  const remove = async () => {
    if (p.builtIn) { await saveInfo(id, { hidden: !p.hidden }); d.close(); draw(); if (!p.hidden) toast(`Removed ${p.title} from your library.`, 'Undo', () => saveInfo(id, { hidden: false }).then(draw)); return; }
    d.close();
    if (!await confirmSheet(`Delete ${p.title}?`, 'This deletes the music and your markings from this iPad. It cannot be undone.', 'Delete')) return;
    const rows = [['info', id], ['files', id], ['ink', id]];
    for (const [sid, s] of sets) if (s.items.includes(id)) { s.items = s.items.filter(x => x !== id); rows.push(['sets', sid, s]); }
    await db.write(rows); info.delete(id); draw();
  };
  const d = sheet('Details', p.about ? h('p', { class: 'note' }, p.about) : null, f.el,
    setBoxes.length ? h('fieldset', {}, h('legend', {}, 'Setlists'), setBoxes) : null,
    p.kind === 'scan' ? h('button', { class: 'btn', onclick: () => { d.close(); editPages(id); } }, 'Add or remove pages') : null,
    h('div', { class: 'row end' }, h('button', { class: 'btn danger', onclick: () => remove().catch(fail) }, p.hidden ? 'Put back in library' : p.builtIn ? 'Remove from library' : 'Delete'),
      h('button', { class: 'btn primary', onclick: () => { try { saveInfo(id, f.read()).then(() => { d.close(); draw(); }).catch(fail); } catch (e) { fail(e); } } }, 'Save')));
}
function editSet(id) {
  const s = id ? sets.get(id) : { name: '', items: [] }, items = s.items.filter(find), name = h('input', { type: 'text', value: s.name, placeholder: 'For example: Daily practice', autocomplete: 'off' });
  const chosen = h('ol', { class: 'chosen' }), add = h('select', { onchange: e => { if (e.target.value) { items.push(e.target.value); redraw(); } } });
  const redraw = () => {
    chosen.replaceChildren(...items.map((pid, i) => h('li', {}, h('span', {}, find(pid).title),
      iconBtn('up', 'Move up', () => { [items[i - 1], items[i]] = [items[i], items[i - 1]]; redraw(); }, { disabled: i === 0 }),
      iconBtn('down', 'Move down', () => { [items[i + 1], items[i]] = [items[i], items[i + 1]]; redraw(); }, { disabled: i === items.length - 1 }),
      iconBtn('close', 'Take out', () => { items.splice(i, 1); redraw(); }))));
    add.replaceChildren(h('option', { value: '' }, 'Add a piece'), ...pieces().filter(p => !p.hidden && !items.includes(p.id)).sort((a, b) => a.title.localeCompare(b.title)).map(p => h('option', { value: p.id }, p.title)));
  };
  redraw();
  const save = async () => {
    const n = name.value.trim(); if (!n) { name.focus(); throw new Error('Give the setlist a name.'); }
    const sid = id ?? 'set-' + crypto.randomUUID(); sets.set(sid, { name: n, items }); await db.put('sets', sid, sets.get(sid)); view = { type: 'set', id: sid }; d.close(); draw();
  };
  const d = sheet(id ? 'Edit setlist' : 'New setlist', h('label', { class: 'field tall' }, 'Name', name), chosen, add,
    h('div', { class: 'row end' }, id ? h('button', { class: 'btn danger', onclick: async () => { d.close(); if (await confirmSheet(`Delete ${s.name}?`, 'The pieces stay in your library.', 'Delete setlist')) { await db.write([['sets', id]]).catch(fail); sets.delete(id); draw(); } } }, 'Delete setlist') : null,
      h('button', { class: 'btn primary', onclick: () => save().catch(fail) }, 'Save setlist')));
}

/* ---------- adding ---------- */
function pick(props) { return new Promise(res => { const i = h('input', { type: 'file', class: 'offscreen', ...props, onchange: () => { res([...i.files]); i.remove(); }, oncancel: () => { res([]); i.remove(); } }); ([...document.querySelectorAll('dialog[open]')].at(-1) ?? document.body).append(i); i.click(); }); }
function addMusic() {
  const d = sheet('Add music', h('div', { class: 'choices' },
    h('button', { onclick: async () => { d.close(); const p = pick({ accept: 'image/*', multiple: true }); addScan(await p).catch(fail); } }, icon('camera'), h('strong', {}, 'Scan paper music'), h('span', {}, 'Take a photo of each page, or choose photos you already have.')),
    h('button', { onclick: async () => { d.close(); const p = pick({ multiple: true }); importScores(await p).catch(fail); } }, icon('file'), h('strong', {}, 'Import a MusicXML file'), h('span', {}, 'From MuseScore, Finale, Sibelius and others: .musicxml, .xml or .mxl.'))));
}
async function thumbOf(page) {
  const img = await createImageBitmap(new Blob([page.buf], { type: 'image/jpeg' })), c = h('canvas', { width: 640, height: 260 }), k = 640 / img.width;
  c.getContext('2d').drawImage(img, 0, -img.height * k * .04, 640, img.height * k); return new Promise(r => c.toBlob(async b => r(await b.arrayBuffer()), 'image/jpeg', .8));
}
const today = () => new Date().toISOString().slice(0, 10);
async function store(meta, file) {
  const id = 'my-' + crypto.randomUUID(), v = { own: true, added: today(), ...meta };
  await db.write([['info', id, v], ['files', id, file]]); info.set(id, v); navigator.storage?.persist?.(); return id;
}
async function addScan(files) {
  if (!files.length) return;
  const pages = await scanPhotos(files); if (!pages) return;
  const f = form({ level: 2 }), count = h('p', { class: 'note' }), label = () => { count.textContent = `${pages.length} page${pages.length > 1 ? 's' : ''} ready.`; }; label();
  let done = false;
  const d = sheet('Save scan', count, h('button', { class: 'btn', onclick: async () => { try { pages.push(...await scanPhotos(await pick({ accept: 'image/*', multiple: true })) ?? []); label(); } catch (e) { fail(e); } } }, icon('camera'), 'Add another page'), f.el,
    h('div', { class: 'row end' }, h('button', { class: 'btn primary', onclick: async e => { if (done) return; try { const m = f.read(); done = true; await store({ kind: 'scan', ...m, thumb: await thumbOf(pages[0]) }, { pages }); d.close(); view = { type: 'all' }; draw(); toast(`Added ${m.title}.`); } catch (x) { done = false; fail(x); } } }, 'Save to library')));
}
async function editPages(id) {
  try {
    const file = await db.get('files', id), pages = file.pages, ink = await db.get('ink', id) ?? [], order = pages.map((_, i) => i), urls = [];
    const grid = h('div', { class: 'pagegrid' }), redraw = () => grid.replaceChildren(...order.map((n, i) => { urls[n] ??= URL.createObjectURL(new Blob([pages[n].buf], { type: 'image/jpeg' })); return h('figure', {}, h('img', { src: urls[n], alt: `Page ${i + 1}` }), h('figcaption', {}, i + 1, iconBtn('up', 'Move earlier', () => { [order[i - 1], order[i]] = [order[i], order[i - 1]]; redraw(); }, { disabled: !i }), iconBtn('trash', 'Remove page', () => { order.splice(i, 1); redraw(); }, { disabled: order.length === 1 }))); }));
    redraw();
    const d = sheet('Pages', grid, h('div', { class: 'row end' }, h('button', { class: 'btn', onclick: async () => { try { const more = await scanPhotos(await pick({ accept: 'image/*', multiple: true })); for (const p of more ?? []) order.push(pages.push(p) - 1); redraw(); } catch (e) { fail(e); } } }, icon('camera'), 'Add a page'),
      h('button', { class: 'btn primary', onclick: async () => { try {
        const kept = order.map(n => pages[n]), v = { ...info.get(id), thumb: await thumbOf(kept[0]) };
        await db.write([['files', id, { pages: kept }], ['info', id, v], ['ink', id, ink.filter(s => order.includes(s.pg)).map(s => ({ ...s, pg: order.indexOf(s.pg) }))]]); info.set(id, v); d.close(); draw();
      } catch (e) { fail(e); } } }, 'Save pages')));
    d.addEventListener('close', () => urls.forEach(u => u && URL.revokeObjectURL(u)));
  } catch (e) { fail(e); }
}
function decode(bytes) { const enc = bytes[0] === 0xFF && bytes[1] === 0xFE ? 'utf-16le' : bytes[0] === 0xFE && bytes[1] === 0xFF ? 'utf-16be' : 'utf-8'; return new TextDecoder(enc).decode(bytes); }
async function readScore(file) {
  const buf = await file.arrayBuffer(), b = new Uint8Array(buf); let xml;
  if (b[0] === 0x50 && b[1] === 0x4B) {
    const z = await unzip(buf), box = z.get('META-INF/container.xml'), root = box && new DOMParser().parseFromString(decode(await box()), 'text/xml').querySelector('rootfile')?.getAttribute('full-path');
    const entry = z.get(root) ?? z.get([...z.keys()].find(n => /\.(musicxml|xml)$/i.test(n) && !n.startsWith('META-INF'))); if (!entry) throw new Error(`"${file.name}" has no score in it.`); xml = decode(await entry());
  } else xml = decode(b);
  const doc = new DOMParser().parseFromString(xml, 'text/xml');
  if (doc.querySelector('parsererror') || !doc.querySelector('score-partwise')) throw new Error(`"${file.name}" is not a MusicXML score. Export it as MusicXML and try again.`);
  const t = q => doc.querySelector(q)?.textContent.trim();
  return { xml, title: t('work-title') || t('movement-title') || file.name.replace(/\.[^.]+$/, ''), composer: t('creator[type="composer"]') || '' };
}
async function importScores(files) {
  let id, n = 0;
  for (const file of files) try {
    const s = await readScore(file), thumb = await engine('incipit', { xml: s.xml });
    id = await store({ kind: 'score', title: s.title, composer: s.composer, level: 2, genre: '', tags: [], thumb }, { xml: s.xml }); n++;
  } catch (e) { fail(e); if (files.length > 1) await new Promise(r => setTimeout(r, 2500)); }
  if (!n) return; view = { type: 'all' }; draw(); if (n === 1) details(id); else toast(`Added ${n} pieces.`);
}

/* ---------- backup ---------- */
async function makeBackup() {
  const enc = new TextEncoder(), out = [], data = { app: 'piano-music', version: 1, info: {}, ink: Object.fromEntries(await db.entries('ink')), sets: Object.fromEntries(sets), pages: {} };
  for (const [id, v] of await db.entries('info')) { data.info[id] = { ...v }; if (v.thumb instanceof ArrayBuffer) { out.push([`thumbs/${id}.jpg`, new Uint8Array(v.thumb)]); delete data.info[id].thumb; } }
  for (const [id, f] of await db.entries('files')) {
    if (f.xml) out.push([`scores/${id}.musicxml`, enc.encode(f.xml)]);
    else data.pages[id] = f.pages.map((p, i) => { const name = `scans/${id}/${i + 1}.jpg`; out.push([name, new Uint8Array(p.buf)]); return { name, w: p.w, h: p.h }; });
  }
  return new File([zip([['library.json', enc.encode(JSON.stringify(data))], ...out])], `piano-backup-${today()}.zip`, { type: 'application/zip' });
}
async function restore([file]) {
  if (!file) return;
  const z = await unzip(await file.arrayBuffer()), lib = z.get('library.json'); if (!lib) throw new Error('This is not a backup from this app.');
  const d = JSON.parse(new TextDecoder().decode(await lib())); if (d.app !== 'piano-music') throw new Error('This is not a backup from this app.');
  if (!await confirmSheet('Restore this backup?', 'Its music, details, markings and setlists replace anything with the same name in the app. Other pieces stay as they are.', 'Restore')) return;
  const rows = [], bytes = async n => { const f = z.get(n); if (!f) throw new Error('This backup is incomplete, so nothing was restored.'); return (await f()).slice().buffer; };
  for (const [id, v] of Object.entries(d.info)) {
    if (v.own && v.kind === 'scan') v.thumb = await bytes(`thumbs/${id}.jpg`);
    rows.push(['info', id, v]);
    if (!v.own) continue;
    if (v.kind === 'score') rows.push(['files', id, { xml: new TextDecoder().decode(await bytes(`scores/${id}.musicxml`)) }]);
    else rows.push(['files', id, { pages: await Promise.all(d.pages[id].map(async p => ({ buf: await bytes(p.name), w: p.w, h: p.h }))) }]);
  }
  for (const s of ['ink', 'sets']) for (const [k, v] of Object.entries(d[s])) rows.push([s, k, v]);
  await db.write(rows); await load(); draw(); toast('Backup restored.');
}
async function settings() {
  const use = await navigator.storage?.estimate?.().catch(() => null), safe = await navigator.storage?.persisted?.().catch(() => false);
  const slot = h('div', { class: 'row' }), last = localStorage.lastBackup;
  const prep = h('button', { class: 'btn primary', onclick: async () => {
    prep.disabled = true; prep.textContent = 'Preparing backup';
    try {
      const f = await makeBackup(), url = URL.createObjectURL(f), done = () => { localStorage.lastBackup = today(); };
      slot.replaceChildren(navigator.canShare?.({ files: [f] }) ? h('button', { class: 'btn primary', onclick: () => navigator.share({ files: [f] }).then(done, e => e.name !== 'AbortError' && fail(e)) }, 'Save backup file')
        : h('a', { class: 'btn primary', href: url, download: f.name, onclick: done }, 'Save backup file'));
    } catch (e) { fail(e); prep.disabled = false; prep.textContent = 'Back up library'; }
  } }, 'Back up library');
  slot.append(prep, h('button', { class: 'btn', onclick: async () => { d.close(); const p = pick({}); restore(await p).catch(fail); } }, 'Restore a backup'));
  const d = sheet('Backup and help', h('h3', {}, 'Backup'), h('p', {}, 'Scans, imports, markings and setlists are kept only on this device. Save a backup to Files or iCloud Drive now and then, and always before deleting the app.'), slot,
    h('p', { class: 'note' }, `${last ? `Last backup ${last}.` : 'No backup yet.'} ${use?.usage ? `Using ${Math.max(1, Math.round(use.usage / 1e6))} MB.` : ''} ${safe ? 'Storage is protected from automatic cleanup.' : ''}`),
    h('h3', {}, 'Turning pages'), h('p', {}, 'Swipe, tap the left or right edge, or use a Bluetooth page-turn pedal set to arrow keys or Page Up and Page Down.'),
    h('h3', {}, 'Finger numbers'), h('p', {}, 'Open a piece, tap the pencil, choose 1 to 5, then tap a note. Yours are blue and replace the printed number on that note. Turn printed numbers off under Display.'),
    h('h3', {}, 'Practice'), h('p', {}, 'Tap a measure to start from there. Choose Left or Right to hear one hand while you play the other. Click adds a metronome and counts you in for one measure. Click only gives a steady beat at the song’s tempo until you stop it.'),
    h('p', { class: 'note' }, 'Music engraving by Verovio (LGPL-3.0).'));
}

/* ---------- start ---------- */
$('add').onclick = addMusic; $('settings').onclick = () => settings().catch(fail);
$('search').oninput = e => { query = e.target.value.trim(); draw(); };
$('sort').value = sort; $('sort').onchange = e => { sort = localStorage.sort = e.target.value; draw(); };
load().then(draw).catch(fail);

if ('serviceWorker' in navigator && !new URLSearchParams(location.search).has('nosw')) {
  const had = !!navigator.serviceWorker.controller; let reloading = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (had && !reloading) { reloading = true; location.reload(); } });
  navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then(reg => {
    const offer = w => toast('New music or app updates are ready.', 'Refresh', () => w.postMessage('activate'));
    if (reg.waiting && had) offer(reg.waiting);
    reg.addEventListener('updatefound', () => { const w = reg.installing; w.addEventListener('statechange', () => { if (w.state === 'installed') had ? offer(w) : toast('Ready to use offline.'); }); });
    document.addEventListener('visibilitychange', () => { if (!document.hidden) reg.update().catch(() => {}); });
  }).catch(e => console.warn('Offline support is unavailable:', e));
}
