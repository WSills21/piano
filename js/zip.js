// Small zip reader and (uncompressed) writer, for .mxl scores and backups.
const crcTable = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xEDB88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
function crc32(b) { let c = 0xFFFFFFFF; for (let i = 0; i < b.length; i++) c = crcTable[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }

export function zip(files) {             // [[name, Uint8Array]]
  const parts = [], central = []; let off = 0;
  for (const [name, data] of files) {
    const n = new TextEncoder().encode(name), crc = crc32(data);
    const common = v => { v.setUint16(2, 0x800, true); v.setUint16(6, 0, true); v.setUint16(8, 0x21, true); v.setUint32(10, crc, true); v.setUint32(14, data.length, true); v.setUint32(18, data.length, true); v.setUint16(22, n.length, true); };
    const l = new Uint8Array(30), lv = new DataView(l.buffer);
    lv.setUint32(0, 0x04034b50, true); common(new DataView(l.buffer, 4)); lv.setUint16(4, 20, true);
    parts.push(l, n, data);
    const c = new Uint8Array(46), cv = new DataView(c.buffer);
    cv.setUint32(0, 0x02014b50, true); common(new DataView(c.buffer, 6)); cv.setUint16(4, 20, true); cv.setUint16(6, 20, true); cv.setUint32(42, off, true);
    central.push(c, n); off += 30 + n.length + data.length;
  }
  const size = central.reduce((s, x) => s + x.length, 0), e = new Uint8Array(22), ev = new DataView(e.buffer);
  ev.setUint32(0, 0x06054b50, true); ev.setUint16(8, files.length, true); ev.setUint16(10, files.length, true); ev.setUint32(12, size, true); ev.setUint32(16, off, true);
  return new Blob([...parts, ...central, e], { type: 'application/zip' });
}

export async function unzip(buffer) {    // Map name -> () => Promise<Uint8Array>
  const b = new Uint8Array(buffer), v = new DataView(buffer), out = new Map();
  let e = b.length - 22;
  while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw new Error('This file is damaged or is not a zip file.');
  let p = v.getUint32(e + 16, true);
  for (let i = v.getUint16(e + 10, true); i > 0; i--) {
    const method = v.getUint16(p + 10, true), size = v.getUint32(p + 20, true), nl = v.getUint16(p + 28, true);
    const at = v.getUint32(p + 42, true), name = new TextDecoder().decode(b.subarray(p + 46, p + 46 + nl));
    out.set(name, async () => {
      const s = at + 30 + v.getUint16(at + 26, true) + v.getUint16(at + 28, true), raw = b.slice(s, s + size);
      if (method === 0) return raw;
      if (method !== 8) throw new Error('This zip file uses a compression type the app cannot open.');
      return new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
    });
    p += 46 + nl + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
  }
  return out;
}
