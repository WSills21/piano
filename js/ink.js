// Pencil markings. On engraved scores each stroke is tied to a measure, in units of
// staff height, so it follows the music when size, key or orientation changes.
// On scans a stroke is stored relative to the page width.
const NS = 'http://www.w3.org/2000/svg';
export const COLORS = { pencil: '#30343b', red: '#c8372d', blue: '#1f63b5', highlight: '#f5c518' };

export class Ink {
  constructor(strokes, save) { this.strokes = strokes; this.save = save; this.undoList = []; this.tool = 'red'; this.active = false; this.penSeen = false; this.views = []; }

  // page: element; frame: how to convert coordinates. Returns the overlay.
  attach(page, frame) {
    const svg = document.createElementNS(NS, 'svg'); svg.setAttribute('class', 'ink'); page.append(svg);
    const view = { page, frame, svg }; this.views.push(view); this.draw(view);
    svg.addEventListener('pointerdown', e => this.down(e, view));
    svg.addEventListener('pointermove', e => this.move(e, view));
    svg.addEventListener('pointerup', e => this.up(e, view));
    svg.addEventListener('pointercancel', () => { this.cur?.el?.remove(); this.cur = null; });
  }
  detach() { this.views = []; this.cur = null; }
  redraw() { this.views.forEach(v => this.draw(v)); }
  draw(view) {
    view.svg.replaceChildren(); view.drawn = [];
    for (const s of this.strokes) {
      const pts = view.frame.toPage(s); if (!pts) continue;
      const el = this.path(s.c, pts, s.w * view.frame.unit(s)); view.svg.append(el); view.drawn.push({ s, pts, el });
    }
  }
  path(color, pts, width) {
    const p = document.createElementNS(NS, 'path');
    p.setAttribute('d', curve(pts)); p.setAttribute('stroke', COLORS[color]); p.setAttribute('stroke-width', width);
    if (color === 'highlight') p.setAttribute('class', 'hl');
    return p;
  }
  pt(e, view) { const r = view.svg.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; }
  down(e, view) {
    if (!this.active) return;
    if (e.pointerType === 'pen') this.penSeen = true;
    else if (this.penSeen && e.pointerType === 'touch') return;      // resting palm
    if (this.cur) return;
    e.preventDefault(); view.svg.setPointerCapture(e.pointerId);
    const p = this.pt(e, view);
    if (this.tool === 'erase') { this.cur = { id: e.pointerId, erase: [] }; this.eraseAt(p, view); return; }
    const width = this.tool === 'highlight' ? .42 : .07;             // in staff heights
    const px = width * view.frame.staff(p);
    this.cur = { id: e.pointerId, pts: [p], width, el: this.path(this.tool, [p], px) }; view.svg.append(this.cur.el);
  }
  move(e, view) {
    const c = this.cur; if (!c || c.id !== e.pointerId) return;
    const list = e.getCoalescedEvents?.() ?? []; 
    for (const ev of list.length ? list : [e]) {
      const p = this.pt(ev, view);
      if (c.erase) { this.eraseAt(p, view); continue; }
      const q = c.pts.at(-1); if (Math.hypot(p[0] - q[0], p[1] - q[1]) > 1) c.pts.push(p);
    }
    c.el?.setAttribute('d', curve(c.pts));
  }
  up(e, view) {
    const c = this.cur; if (!c || c.id !== e.pointerId) return; this.cur = null;
    if (c.erase) { if (c.erase.length) this.commit({ removed: c.erase }); return; }
    c.el.remove();
    const s = { c: this.tool, w: c.width, ...view.frame.fromPage(c.pts) };
    this.strokes.push(s); this.commit({ added: [s] }); this.draw(view);
  }
  eraseAt([x, y], view) {
    for (const d of [...view.drawn]) if (d.pts.some(([a, b], i) => segDist(x, y, a, b, ...(d.pts[i + 1] ?? [a, b])) < 11)) {
      d.el.remove(); view.drawn.splice(view.drawn.indexOf(d), 1);
      this.strokes.splice(this.strokes.indexOf(d.s), 1); this.cur.erase.push(d.s);
    }
  }
  commit(op) { this.undoList.push(op); this.save(this.strokes); this.onchange?.(); }
  undo() {
    const op = this.undoList.pop(); if (!op) return;
    for (const s of op.added ?? []) this.strokes.splice(this.strokes.indexOf(s), 1);
    this.strokes.push(...op.removed ?? []); this.save(this.strokes); this.redraw(); this.onchange?.();
  }
  clear() { if (!this.strokes.length) return; const removed = this.strokes.splice(0); this.commit({ removed }); this.redraw(); }
}
const curve = p => p.length === 1 ? `M${p[0]}l.01 0` : `M${p[0]}` + p.slice(1).map((q, i) => i === p.length - 2 ? `L${q}` : `Q${q} ${(q[0] + p[i + 2][0]) / 2},${(q[1] + p[i + 2][1]) / 2}`).join('');
function segDist(x, y, a, b, c, d) { const l = (c - a) ** 2 + (d - b) ** 2, t = l ? Math.max(0, Math.min(1, ((x - a) * (c - a) + (y - b) * (d - b)) / l)) : 0; return Math.hypot(x - a - t * (c - a), y - b - t * (d - b)); }
const r3 = n => Math.round(n * 1000) / 1000;

// boxes: [{i, x, y, w, h (staff height), bottom}] for the measures on this page.
export function scoreFrame(boxes) {
  const near = ([x, y]) => {
    let best, bd = Infinity;
    for (const b of boxes) { const dx = Math.max(b.x - x, 0, x - b.x - b.w), dy = Math.max(b.y - y, 0, y - b.bottom), d = dx * dx + dy * dy * 4; if (d < bd) { bd = d; best = b; } }
    return best;
  };
  return {
    staff: p => near(p)?.h ?? 30,
    unit: s => boxes.find(b => b.i === s.m)?.h ?? 30,
    fromPage(pts) {
      const b = near(pts[0]), xs = pts.map(p => p[0]), wide = Math.max(...xs) - Math.min(...xs) > b.w * .5;   // long marks stretch with the measure
      const ax = (pts[0][0] - b.x) / b.w;
      return { m: b.i, wide, ax: r3(ax), p: pts.map(([x, y]) => [wide ? r3((x - b.x) / b.w) : r3((x - pts[0][0]) / b.h), r3((y - b.y) / b.h)]) };
    },
    toPage(s) {
      const b = boxes.find(b => b.i === s.m); if (!b) return null;
      return s.p.map(([x, y]) => [s.wide ? b.x + x * b.w : b.x + s.ax * b.w + x * b.h, b.y + y * b.h]);
    },
  };
}
export function scanFrame(index, width) {
  return {
    staff: () => width * .035, unit: () => width * .035,
    fromPage: pts => ({ pg: index, p: pts.map(([x, y]) => [Math.round(x / width * 1e5) / 1e5, Math.round(y / width * 1e5) / 1e5]) }),
    toPage: s => s.pg === index ? s.p.map(([x, y]) => [x * width, y * width]) : null,
  };
}
