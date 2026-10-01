// Cloudflare entry point. Static files in /public are served by Cloudflare
// directly; this only handles /api/* and the /book link. The booking logic is
// the same code the local dev server and the tests run.
import { handle as handleEvent } from '../api/event.js';
import { handle as handleReservation } from '../api/reservations.js';

const routes = { '/api/event': handleEvent, '/api/reservations': handleReservation };
const SETTINGS = ['TABLELIST_MODE', 'TABLELIST_API_KEY', 'TABLELIST_VENUE_ID', 'TABLELIST_NOTES_IN_NAME'];

export default {
  async fetch(request, env) {
    // The shared code reads its settings from process.env.
    for (const key of SETTINGS) if (typeof env[key] === 'string') process.env[key] = env[key];

    const url = new URL(request.url);
    const route = routes[url.pathname];
    if (!route) {
      // /book (and anything else that reaches here) is the booking page.
      return env.ASSETS.fetch(new Request(new URL('/', url), request));
    }

    let body = {};
    if (request.method === 'POST') {
      try {
        body = await request.json();
      } catch {}
    }
    const out = await route({ method: request.method, query: Object.fromEntries(url.searchParams), body });
    if (request.method === 'POST') {
      console.log(`booking attempt ${body.date} ${[].concat(body.tableIds || body.tableId).join('+')} -> ${out.status} ${out.json.code || (out.json.ok ? 'CONFIRMED' : '')}`);
    }
    return Response.json(out.json, { status: out.status, headers: { 'cache-control': 'no-store' } });
  },
};
