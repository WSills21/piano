// Finds the pitch of a sound sample. Returns {freq, clarity} or null for silence or noise.
export function detectPitch(x, rate) {
  const n = x.length; let sum = 0, mean = 0;
  for (const v of x) mean += v / n;
  for (const v of x) sum += (v - mean) ** 2;
  if (Math.sqrt(sum / n) < 0.004) return null;
  const maxLag = Math.min(Math.floor(rate / 26), n >> 1), win = n - maxLag, step = win > 3000 ? 2 : 1, d = new Float32Array(maxLag + 1);
  for (let lag = 0; lag <= maxLag; lag++) {
    let ac = 0, m = 0;
    for (let i = 0; i < win; i += step) { const a = x[i] - mean, b = x[i + lag] - mean; ac += a * b; m += a * a + b * b; }
    d[lag] = m ? 2 * ac / m : 0;
  }
  // Strongest repeat after the curve first dips below zero; take the earliest one nearly as strong.
  let start = 1; while (start < maxLag && d[start] > 0) start++;
  // Peak height between samples, which matters when a cycle is only a few samples long.
  const height = i => { const a = d[i - 1], b = d[i], c = d[i + 1], q = a - 2 * b + c; return q ? Math.min(1, b - (a - c) ** 2 / (8 * q)) : b; };
  const peaks = []; let top = 0;
  for (let i = Math.max(start, 2); i < maxLag; i++) if (d[i] > 0 && d[i] >= d[i - 1] && d[i] > d[i + 1]) { peaks.push(i); top = Math.max(top, height(i)); }
  if (top < 0.8) return null;
  const p = peaks.find(i => height(i) >= top * 0.93), fine = i => { const a = d[i - 1], b = d[i], c = d[i + 1], q = a - 2 * b + c; return q ? i + (a - c) / (2 * q) : i; };
  // Measure over many cycles for precision, stepping out so the right cycle is always followed.
  let period = fine(p), k = 1;
  while (true) {
    const next = Math.min(k * 2, Math.floor((maxLag - 2) / period)); if (next <= k) break;
    const mid = Math.round(period * next), r = Math.max(1, Math.floor(period / 4)); let best = mid;
    for (let i = Math.max(1, mid - r); i <= Math.min(maxLag - 1, mid + r); i++) if (d[i] > d[best]) best = i;
    if (d[best] < 0.8) break;
    period = fine(best) / next; k = next;
  }
  return { freq: rate / period, clarity: top };
}
export const NAMES = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];
export const noteFreq = (midi, a4) => a4 * 2 ** ((midi - 69) / 12);
export function nearest(freq, a4) { const m = 69 + 12 * Math.log2(freq / a4), midi = Math.round(m); return { midi, name: NAMES[((midi % 12) + 12) % 12], octave: Math.floor(midi / 12) - 1, cents: (m - midi) * 100 }; }
