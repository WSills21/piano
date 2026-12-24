let worker, seq = 0;
const waiting = new Map();

function start() {
  worker = new Worker(new URL('./engine-worker.js', import.meta.url), { type: 'module' });
  worker.onmessage = ({ data }) => {
    const p = waiting.get(data.id); waiting.delete(data.id);
    if (data.error) p?.reject(new Error(data.error)); else p?.resolve(data.result);
  };
  worker.onerror = e => {
    e.preventDefault?.();
    for (const p of waiting.values()) p.reject(new Error('The notation engine could not start. Close the app and open it again.'));
    waiting.clear(); worker.terminate(); worker = null;
  };
}
export function engine(job, args) {
  if (!worker) start();
  return new Promise((resolve, reject) => {
    const id = ++seq; waiting.set(id, { resolve, reject });
    worker.postMessage({ id, job, args });
  });
}
