// node tools/serve.mjs  -> http://localhost:8123
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), T = { html: 'text/html', js: 'text/javascript', mjs: 'text/javascript', css: 'text/css', svg: 'image/svg+xml', png: 'image/png', json: 'application/json', webmanifest: 'application/manifest+json', musicxml: 'application/xml' };
http.createServer((q, s) => {
  let p = path.normalize(path.join(root, decodeURIComponent(new URL(q.url, 'http://x').pathname))); if (p.endsWith(path.sep)) p += 'index.html';
  if (!p.startsWith(root) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { s.writeHead(404); return s.end('Not found'); }
  s.writeHead(200, { 'Content-Type': T[p.split('.').pop()] ?? 'text/plain', 'Cache-Control': 'no-cache' }); fs.createReadStream(p).pipe(s);
}).listen(8123, '127.0.0.1', () => console.log('http://localhost:8123'));
