// Local development only. In production Vercel serves /public and /api itself.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { existsSync, readFileSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('.', import.meta.url));

// .env.local -> process.env (real environment variables win).
if (existsSync(join(root, '.env.local'))) {
  for (const line of readFileSync(join(root, '.env.local'), 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2];
  }
}

const routes = {
  '/api/event': (await import('./api/event.js')).handle,
  '/api/reservations': (await import('./api/reservations.js')).handle,
};
const { handle: handleWaitlist } = await import('./api/waitlist.js');
const waitlistStore = (await import('./lib/waitlist.js')).memoryStore();
const STAFF_KEY = process.env.WAITLIST_STAFF_KEY || 'dev';
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg' };

createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  try {
    if (['/api/waitlist', '/api/waitlist/status', '/api/waitlist/clear'].includes(url.pathname)) {
      let raw = '';
      for await (const chunk of req) raw += chunk;
      let body = {};
      try {
        body = raw ? JSON.parse(raw) : {};
      } catch {}
      const out = await handleWaitlist({ method: req.method, path: url.pathname, query: Object.fromEntries(url.searchParams), body, staffKey: STAFF_KEY, providedKey: req.headers['x-staff-key'], store: waitlistStore });
      res.writeHead(out.status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
      return res.end(JSON.stringify(out.json));
    }
    if (routes[url.pathname]) {
      let raw = '';
      for await (const chunk of req) raw += chunk;
      let body = {};
      try {
        body = raw ? JSON.parse(raw) : {};
      } catch {}
      const out = await routes[url.pathname]({ method: req.method, query: Object.fromEntries(url.searchParams), body });
      if (req.method === 'POST') console.log(`${new Date().toLocaleTimeString()} booking attempt ${body.date} ${[].concat(body.tableIds || body.tableId).join('+')} -> ${out.status} ${out.json.code || (out.json.ok ? 'CONFIRMED' : '')}`);
      res.writeHead(out.status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
      return res.end(JSON.stringify(out.json));
    }
    let path = url.pathname === '/' || url.pathname === '/book' ? '/index.html' : url.pathname;
    if (!extname(path)) path += '.html'; // /waitlist -> waitlist.html, as Cloudflare does
    const file = join(root, 'public', normalize(path).replace(/^(\.\.[/\\])+/, ''));
    const data = await readFile(file);
    res.writeHead(200, { 'content-type': types[extname(file)] || 'application/octet-stream' });
    res.end(data);
  } catch {
    res.writeHead(404).end('Not found');
  }
}).listen(process.env.PORT || 3000, () => {
  console.log(`Lobby booking: http://localhost:${process.env.PORT || 3000}/book   (Tablelist mode: ${process.env.TABLELIST_MODE === 'live' ? 'LIVE' : 'mock'})`);
});
