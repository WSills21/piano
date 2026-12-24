// node tools/build.mjs
// Compiles music/ into scores/, draws library pictures, and refreshes the offline file list.
import fs from 'node:fs'; import path from 'node:path'; import crypto from 'node:crypto'; import { fileURLToPath } from 'node:url';
import { toMusicXML } from './score.mjs'; import { incipit } from '../js/engrave.js'; import { makeIcons } from './icons.mjs';
import createModule from '../vendor/verovio/verovio-module.mjs'; import { VerovioToolkit } from '../vendor/verovio/verovio.mjs';
process.chdir(path.join(path.dirname(fileURLToPath(import.meta.url)), '..'));

const old = fs.existsSync('scores/catalog.json') ? JSON.parse(fs.readFileSync('scores/catalog.json')) : [];
const tk = new VerovioToolkit(await createModule()), today = new Date().toISOString().slice(0, 10);
tk.setOptions({ xmlIdSeed: 7 });
const sources = fs.readdirSync('music').filter(f => f.endsWith('.txt')).sort(), out = new Map(), catalog = [];
for (const f of sources) {
  const id = f.slice(0, -4), { meta: m, xml } = toMusicXML(fs.readFileSync('music/' + f, 'utf8'), f);
  for (const k of ['title', 'composer', 'genre', 'level']) if (!m[k]) throw new Error(`${f}: missing "${k}:"`);
  if (!(+m.level >= 1 && +m.level <= 5)) throw new Error(`${f}: level must be 1 to 5`);
  tk.resetXmlIdSeed?.(7);
  out.set(`${id}.musicxml`, xml); out.set(`${id}.svg`, incipit(tk, xml));
  catalog.push({ id, title: m.title, composer: m.composer, genre: m.genre, level: +m.level, tags: (m.tags ?? '').split(',').map(s => s.trim()).filter(Boolean), about: m.about, added: old.find(o => o.id === id)?.added ?? today });
}
out.set('catalog.json', JSON.stringify(catalog, null, 1));
for (const f of fs.readdirSync('scores')) if (!out.has(f)) fs.rmSync('scores/' + f);
for (const [f, s] of out) fs.writeFileSync('scores/' + f, s);
if (!fs.existsSync('icons/icon-512.png')) makeIcons('icons');

const files = {}, add = f => { files[f] = crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex').slice(0, 12); };
['index.html', 'manifest.webmanifest'].forEach(add);
for (const d of ['css', 'js', 'icons', 'scores', 'vendor/verovio']) fs.readdirSync(d).sort().filter(f => !f.endsWith('.md')).forEach(f => add(`${d}/${f}`));
const tpl = fs.readFileSync('tools/sw-template.js', 'utf8'), version = crypto.createHash('sha256').update(JSON.stringify(files) + tpl).digest('hex').slice(0, 10);
fs.writeFileSync('sw.js', tpl.replace('/*FILES*/{}', JSON.stringify(files, null, 1)).replace('/*VERSION*/', version));
console.log(`${catalog.length} pieces, ${Object.keys(files).length} offline files, version ${version}`);
