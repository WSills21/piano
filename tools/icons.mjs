// Draws the app icon: a quarter note on a staff.
import zlib from 'node:zlib'; import fs from 'node:fs';
function ink(x, y) {                             // unit square -> [r,g,b]
  const bg = [36, 76, 120], paper = [248, 250, 252], a = -0.36, dx = x - .45, dy = y - .62;
  const u2 = dx * Math.cos(a) + dy * Math.sin(a), v2 = -dx * Math.sin(a) + dy * Math.cos(a);
  if ((u2 / .125) ** 2 + (v2 / .088) ** 2 < 1) return paper;
  if (x > .541 && x < .569 && y > .2 && y < .59) return paper;
  for (let i = 0; i < 5; i++) if (Math.abs(y - (.3 + i * .107)) < .0055) return [126, 163, 204];
  return bg;
}
function png(n) {
  const raw = Buffer.alloc(n * (n * 3 + 1)), S = 4;
  for (let y = 0, o = 0; y < n; y++) { raw[o++] = 0; for (let x = 0; x < n; x++) { const c = [0, 0, 0]; for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) ink((x + (i + .5) / S) / n, (y + (j + .5) / S) / n).forEach((v, k) => { c[k] += v; }); for (const v of c) raw[o++] = Math.round(v / S / S); } }
  const chunk = (t, d) => { const b = Buffer.concat([Buffer.from(t), d]), l = Buffer.alloc(4), c = Buffer.alloc(4); l.writeUInt32BE(d.length); c.writeUInt32BE(zlib.crc32(b)); return Buffer.concat([l, b, c]); };
  const h = Buffer.alloc(13); h.writeUInt32BE(n, 0); h.writeUInt32BE(n, 4); h[8] = 8; h[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', h), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}
export const makeIcons = dir => [180, 192, 512].forEach(n => fs.writeFileSync(`${dir}/icon-${n}.png`, png(n)));
