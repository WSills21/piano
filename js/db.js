// Everything the user owns lives in IndexedDB on this device.
// info: per-piece details and settings   files: scores and scanned pages
// ink: pencil markings                   sets: setlists
const STORES = ['info', 'files', 'ink', 'sets'];
let opening;
function open() {
  return opening ??= new Promise((res, rej) => {
    const r = indexedDB.open('piano-music', 1);
    r.onupgradeneeded = () => STORES.forEach(s => r.result.createObjectStore(s));
    r.onsuccess = () => { r.result.onclose = () => { opening = null; }; res(r.result); };
    r.onerror = () => { opening = null; rej(r.error); };
  });
}
async function run(stores, mode, fn) {
  const db = await open();
  return new Promise((res, rej) => {
    const tx = db.transaction(stores, mode);
    const out = fn(tx);
    tx.oncomplete = () => res(out?.result);
    tx.onerror = tx.onabort = () => rej(tx.error?.name === 'QuotaExceededError'
      ? new Error('This iPad is out of storage space for the app.') : tx.error);
  });
}
export const get = (s, k) => run([s], 'readonly', tx => tx.objectStore(s).get(k));
export const put = (s, k, v) => run([s], 'readwrite', tx => tx.objectStore(s).put(v, k));
export async function entries(s) {
  let keys, vals;
  await run([s], 'readonly', tx => { const o = tx.objectStore(s); keys = o.getAllKeys(); vals = o.getAll(); });
  return keys.result.map((k, i) => [k, vals.result[i]]);
}
// rows: [store, key, value]; value undefined deletes. All or nothing.
export const write = rows => run(STORES, 'readwrite', tx => {
  for (const [s, k, v] of rows) v === undefined ? tx.objectStore(s).delete(k) : tx.objectStore(s).put(v, k);
});
