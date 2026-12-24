// Runs the Verovio engraver off the main thread.
import createModule from '../vendor/verovio/verovio-module.mjs';
import { VerovioToolkit } from '../vendor/verovio/verovio.mjs';
import { layoutOptions, incipit } from './engrave.js';

const ready = createModule().then(m => new VerovioToolkit(m));

const jobs = {
  layout(tk, { xml, width, height, scale, transpose }) {
    tk.setOptions(layoutOptions(width, height, scale, transpose));
    if (!tk.loadData(xml)) throw new Error('This score could not be read.');
    const n = tk.getPageCount();
    if (!n) throw new Error('This score has no music in it.');
    const pages = [];
    for (let i = 1; i <= n; i++) pages.push(tk.renderToSVG(i));
    const timemap = tk.renderToTimemap({ includeMeasures: true, includeRests: false });
    const midi = {};
    for (const e of timemap) for (const id of e.on ?? []) {
      const base = id.replace(/-rend\d+$/, '');
      if (!midi[base]) { const v = tk.getMIDIValuesForElement(base); midi[base] = [v.pitch, v.duration]; }
    }
    return { pages, timemap, midi };
  },
  incipit(tk, { xml }) { return incipit(tk, xml); },
};

onmessage = async ({ data: { id, job, args } }) => {
  try { postMessage({ id, result: jobs[job](await ready, args) }); }
  catch (e) { postMessage({ id, error: e?.message || 'The notation engine failed.' }); }
};
