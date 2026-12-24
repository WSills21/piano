// Turns a photo of paper music into a flat, clean page.
import { h, icon, iconBtn, fail } from './ui.js';

function loadPhoto(file) {
  return new Promise((res, rej) => {
    const url = URL.createObjectURL(file), img = new Image();
    img.onload = () => {
      const k = Math.min(1, 2600 / Math.max(img.naturalWidth, img.naturalHeight));
      const c = h('canvas', { width: Math.round(img.naturalWidth * k), height: Math.round(img.naturalHeight * k) });
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url); res(c);
    };
    img.onerror = () => { URL.revokeObjectURL(url); rej(new Error(`"${file.name}" is not a photo the app can open.`)); };
    img.src = url;
  });
}
function rotated(c) {
  const r = h('canvas', { width: c.height, height: c.width }), g = r.getContext('2d');
  g.translate(r.width, 0); g.rotate(Math.PI / 2); g.drawImage(c, 0, 0); return r;
}
// Homography from the unit square to the four corners (TL, TR, BR, BL).
function squareTo([a, b, c, d]) {
  const dx1 = b.x - c.x, dx2 = d.x - c.x, sx = a.x - b.x + c.x - d.x, dy1 = b.y - c.y, dy2 = d.y - c.y, sy = a.y - b.y + c.y - d.y;
  const det = dx1 * dy2 - dx2 * dy1, g = (sx * dy2 - dx2 * sy) / det, i = (dx1 * sy - sx * dy1) / det;
  return [b.x - a.x + g * b.x, d.x - a.x + i * d.x, a.x, b.y - a.y + g * b.y, d.y - a.y + i * d.y, a.y, g, i];
}
export function flatten(src, corners, clean) {
  const dist = (p, q) => Math.hypot(p.x - q.x, p.y - q.y), [A, B, C, D] = corners;
  let W = Math.max(dist(A, B), dist(D, C)), H = Math.max(dist(A, D), dist(B, C));
  const k = Math.min(1, 2200 / Math.max(W, H)); W = Math.max(50, Math.round(W * k)); H = Math.max(50, Math.round(H * k));
  const s = src.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, src.width, src.height), sd = s.data, sw = s.width, sh = s.height;
  const o = h('canvas', { width: W, height: H }), g = o.getContext('2d'), im = g.createImageData(W, H), d = im.data, m = squareTo(corners);
  for (let y = 0, i = 0; y < H; y++) for (let x = 0; x < W; x++, i += 4) {
    const u = (x + .5) / W, v = (y + .5) / H, z = m[6] * u + m[7] * v + 1;
    const px = Math.max(0, Math.min(sw - 1.001, (m[0] * u + m[1] * v + m[2]) / z)), py = Math.max(0, Math.min(sh - 1.001, (m[3] * u + m[4] * v + m[5]) / z));
    const x0 = px | 0, y0 = py | 0, fx = px - x0, fy = py - y0, p = (y0 * sw + x0) * 4, q = p + sw * 4;
    for (let c = 0; c < 3; c++) d[i + c] = (sd[p + c] * (1 - fx) + sd[p + 4 + c] * fx) * (1 - fy) + (sd[q + c] * (1 - fx) + sd[q + 4 + c] * fx) * fy;
    d[i + 3] = 255;
  }
  if (clean) whiten(d, W, H);
  g.putImageData(im, 0, 0); return o;
}
// Divide by the local paper brightness so shadows vanish and ink stays dark.
function whiten(d, W, H) {
  const B = 24, bw = Math.ceil(W / B), bh = Math.ceil(H / B), bg = new Float32Array(bw * bh);
  for (let by = 0; by < bh; by++) for (let bx = 0; bx < bw; bx++) {
    const v = [];
    for (let y = by * B; y < Math.min(H, by * B + B); y += 2) for (let x = bx * B; x < Math.min(W, bx * B + B); x += 2) { const i = (y * W + x) * 4; v.push(d[i] * .3 + d[i + 1] * .59 + d[i + 2] * .11); }
    v.sort((a, b) => a - b); bg[by * bw + bx] = v[Math.floor(v.length * .85)];
  }
  const sm = new Float32Array(bg.length);
  for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) {
    let best = 0, sum = 0, n = 0;
    for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) { const a = bg[(y + j) * bw + x + i]; if (x + i >= 0 && x + i < bw && a !== undefined) { best = Math.max(best, a); sum += a; n++; } }
    sm[y * bw + x] = Math.max(40, (best + sum / n) / 2);
  }
  for (let y = 0, i = 0; y < H; y++) {
    const gy = Math.max(0, Math.min(bh - 1.001, y / B - .5)), y0 = gy | 0, fy = gy - y0, y1 = Math.min(bh - 1, y0 + 1);
    for (let x = 0; x < W; x++, i += 4) {
      const gx = Math.max(0, Math.min(bw - 1.001, x / B - .5)), x0 = gx | 0, fx = gx - x0, x1 = Math.min(bw - 1, x0 + 1);
      const p = (sm[y0 * bw + x0] * (1 - fx) + sm[y0 * bw + x1] * fx) * (1 - fy) + (sm[y1 * bw + x0] * (1 - fx) + sm[y1 * bw + x1] * fx) * fy;
      const v = (d[i] * .3 + d[i + 1] * .59 + d[i + 2] * .11) / p, t = Math.max(0, Math.min(1, (v - .28) / .6));
      d[i] = d[i + 1] = d[i + 2] = 255 * t;
    }
  }
}
export async function canvasPage(c) {
  const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', .85));
  if (!blob) throw new Error('The page could not be saved. Try a smaller photo.');
  return { buf: await blob.arrayBuffer(), w: c.width, h: c.height };
}
function cropOne(photo, label) {
  return new Promise(resolve => {
    let src = photo, clean = true, pts;
    const reset = () => { const x = src.width * .04, y = src.height * .04; pts = [[x, y], [src.width - x, y], [src.width - x, src.height - y], [x, src.height - y]].map(([x, y]) => ({ x, y })); };
    const view = h('canvas', { class: 'crop-view' }), stage = h('div', { class: 'crop-stage' }, view);
    let k = 1, drag = -1;
    const PAD = 24;
    const draw = () => {
      const r = stage.getBoundingClientRect(), dpr = Math.min(2, devicePixelRatio || 1);
      if (!r.width) return;
      k = Math.min((r.width - PAD * 2) / src.width, (r.height - PAD * 2) / src.height);
      const w = src.width * k + PAD * 2, hh = src.height * k + PAD * 2;
      view.width = w * dpr; view.height = hh * dpr; view.style.width = w + 'px'; view.style.height = hh + 'px';
      const g = view.getContext('2d'); g.scale(dpr, dpr); g.translate(PAD, PAD);
      g.drawImage(src, 0, 0, src.width * k, src.height * k);
      g.beginPath(); g.rect(0, 0, src.width * k, src.height * k); pts.forEach((p, i) => g[i ? 'lineTo' : 'moveTo'](p.x * k, p.y * k)); g.closePath();
      g.fillStyle = 'rgba(12,18,28,.55)'; g.fill('evenodd');
      g.beginPath(); pts.forEach((p, i) => g[i ? 'lineTo' : 'moveTo'](p.x * k, p.y * k)); g.closePath(); g.strokeStyle = '#7fb0e6'; g.lineWidth = 2; g.stroke();
      for (const p of pts) { g.beginPath(); g.arc(p.x * k, p.y * k, 13, 0, 7); g.fillStyle = '#fff'; g.fill(); g.lineWidth = 4; g.stroke(); }
    };
    const pos = e => { const r = view.getBoundingClientRect(); return { x: (e.clientX - r.left - PAD) / k, y: (e.clientY - r.top - PAD) / k }; };
    view.onpointerdown = e => { const p = pos(e); let best = 60 / k; drag = -1; pts.forEach((q, i) => { const d = Math.hypot(p.x - q.x, p.y - q.y); if (d < best) { best = d; drag = i; } }); if (drag >= 0) view.setPointerCapture(e.pointerId); };
    view.onpointermove = e => { if (drag < 0) return; const p = pos(e); pts[drag] = { x: Math.max(0, Math.min(src.width, p.x)), y: Math.max(0, Math.min(src.height, p.y)) }; draw(); };
    view.onpointerup = view.onpointercancel = () => { drag = -1; };
    const finish = v => { ro.disconnect(); d.close(); d.remove(); resolve(v); };
    const d = h('dialog', { class: 'full', 'aria-label': 'Crop page' },
      h('header', {}, iconBtn('close', 'Cancel scan', () => finish(null)), h('h2', {}, label), h('span', { class: 'hint' }, 'Drag the dots to the corners of the page')),
      stage,
      h('footer', {}, h('button', { class: 'btn', onclick: () => { src = rotated(src); reset(); draw(); } }, icon('rotate'), 'Rotate'),
        h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: true, onchange: e => { clean = e.target.checked; } }), 'Remove shadows'),
        h('button', { class: 'btn primary', onclick: e => { e.target.disabled = true; e.target.textContent = 'Saving page'; setTimeout(async () => { try { finish(await canvasPage(flatten(src, pts, clean))); } catch (x) { fail(x); finish(null); } }, 30); } }, 'Use this page')));
    d.addEventListener('cancel', e => { e.preventDefault(); finish(null); });
    reset(); document.body.append(d); d.showModal();
    const ro = new ResizeObserver(draw); ro.observe(stage);
  });
}
// Returns the finished pages, or null if the person cancelled.
export async function scanPhotos(files) {
  const pages = [];
  for (let i = 0; i < files.length; i++) {
    const p = await cropOne(await loadPhoto(files[i]), files.length > 1 ? `Page ${i + 1} of ${files.length}` : 'Crop page');
    if (!p) return null;
    pages.push(p);
  }
  return pages;
}
