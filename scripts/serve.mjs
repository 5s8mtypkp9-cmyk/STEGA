import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';

const dist = new URL('../dist/', import.meta.url);
await stat(new URL('index.html', dist));
const port = Number(process.env.STEGA_PORT || 4173);
const base = process.env.STEGA_BASE || '/';
if (!/^\/(?:[a-zA-Z0-9_-]+\/)*$/.test(base)) throw new Error('Sous-chemin invalide');
const types = new Map(Object.entries({
  html: 'text/html; charset=utf-8',
  js: 'text/javascript; charset=utf-8',
  css: 'text/css; charset=utf-8',
  webmanifest: 'application/manifest+json',
  png: 'image/png',
}));

createServer(async (request, response) => {
  const pathname = new URL(request.url, 'http://127.0.0.1').pathname;
  const file = pathname.slice(base.length) || 'index.html';
  if (pathname === base.slice(0, -1) && base !== '/') {
    response.writeHead(308, { Location: base }).end();
    return;
  }
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    response.writeHead(405, { Allow: 'GET, HEAD' }).end();
    return;
  }
  if (!pathname.startsWith(base) || !/^(?:assets\/)?[\w-]+\.(?:html|js|css|webmanifest|png)$/.test(file)) {
    response.writeHead(404).end();
    return;
  }
  try {
    const contents = await readFile(new URL(file, dist));
    response.writeHead(200, {
      'Content-Type': types.get(file.split('.').at(-1)),
      'Content-Length': contents.byteLength,
      'Cache-Control': 'no-cache',
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
      'Referrer-Policy': 'no-referrer',
    });
    response.end(request.method === 'HEAD' ? undefined : contents);
  } catch {
    response.writeHead(404).end();
  }
}).listen(port, '127.0.0.1', () => console.log('STEGA · http://127.0.0.1:' + port + base));
