export function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k in el && !k.includes('-') && k !== 'list') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...kids.flat(9).filter(x => x != null && x !== false));
  return el;
}
const P = {
  back: 'M15 5l-7 7 7 7', next: 'M9 5l7 7-7 7', plus: 'M12 5v14M5 12h14', minus: 'M5 12h14', close: 'M6 6l12 12M18 6L6 18',
  up: 'M6 15l6-6 6 6', down: 'M6 9l6 6 6-6', play: 'M8 5l11 7-11 7z', pause: 'M8 5v14M16 5v14', rewind: 'M6 5v14M19 5l-9 7 9 7z',
  heart: 'M12 20C5 15 3 11.500 3 8.500A4.500 4.500 0 0112 7a4.500 4.500 0 019 1.500C21 11.500 19 15 12 20z',
  pen: 'M4 20l1-5L16 4l4 4L9 19z M14 6l4 4', erase: 'M9 20l-5-5L14 5l6 6-9 9zM9 10l6 6M9 20h11', undo: 'M4 9h10a5 5 0 010 10H8M8 5L4 9l4 4',
  metro: 'M8 4h8l3 16H5zM12 16l6-10', loop: 'M4 11V9a3 3 0 013-3h12M16 3l3 3-3 3M20 13v2a3 3 0 01-3 3H5M8 21l-3-3 3-3', more: 'M5 12h.01M12 12h.01M19 12h.01',
  camera: 'M3 8h4l2-3h6l2 3h4v11H3zM12 17a4 4 0 100-8 4 4 0 000 8z', file: 'M6 3h8l4 4v14H6zM14 3v4h4', gear: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 9.500a2.500 2.500 0 100-5 2.500 2.500 0 000 5zM9 19.500a2.500 2.500 0 100-5 2.500 2.500 0 000 5z',
  tuner: 'M8 3v7a4 4 0 008 0V3M12 14v7',
  rotate: 'M5 12a7 7 0 107-7H8M11 2L8 5l3 3', trash: 'M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13',
};
export function icon(name) {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('class', 'icon'); s.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS(s.namespaceURI, 'path'); p.setAttribute('d', P[name]); s.append(p); return s;
}
export const iconBtn = (name, label, onclick, props = {}) => h('button', { type: 'button', class: 'ib', 'aria-label': label, title: label, onclick, ...props }, icon(name));

let toastTimer;
export function toast(text, action, fn) {
  const t = document.getElementById('toast'); clearTimeout(toastTimer);
  t.replaceChildren(h('span', {}, text), action ? h('button', { type: 'button', onclick: () => { t.hidden = true; fn(); } }, action) : '');
  t.hidden = false;
  if (!action) toastTimer = setTimeout(() => { t.hidden = true; }, 4500);
}
export const fail = e => { console.error(e); toast(e?.message || 'Something went wrong. Try again.'); };

// A bottom-to-centre sheet. Resolves when it closes.
export function sheet(title, ...body) {
  const d = h('dialog', { class: 'sheet', 'aria-label': title },
    h('header', {}, h('h2', {}, title), iconBtn('close', 'Close', () => d.close())), h('div', { class: 'body' }, body));
  document.body.append(d); d.showModal();
  d.addEventListener('click', e => { if (e.target === d) d.close(); });
  d.addEventListener('close', () => d.remove());
  return d;
}
export function confirmSheet(title, text, action) {
  return new Promise(res => {
    let ok = false;
    const d = sheet(title, h('p', {}, text), h('div', { class: 'row end' },
      h('button', { class: 'btn', onclick: () => d.close() }, 'Cancel'),
      h('button', { class: 'btn danger', onclick: () => { ok = true; d.close(); } }, action)));
    d.addEventListener('close', () => res(ok));
  });
}
