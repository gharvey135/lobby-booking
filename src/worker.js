// Cloudflare entry point. Static files in /public are served by Cloudflare
// directly; this only handles /api/* and the /book link. The booking logic is
// the same code the local dev server and the tests run.
import { handle as handleEvent } from '../api/event.js';
import { handle as handleReservation } from '../api/reservations.js';
import { handle as handleWaitlist } from '../api/waitlist.js';
import { d1Store } from '../lib/waitlist.js';

const routes = { '/api/event': handleEvent, '/api/reservations': handleReservation };
const SETTINGS = ['TABLELIST_MODE', 'TABLELIST_API_KEY', 'TABLELIST_VENUE_ID', 'TABLELIST_NOTES_IN_NAME', 'WAITLIST_OPEN_TONIGHT'];

export default {
  async fetch(request, env) {
    // The shared code reads its settings from process.env.
    for (const key of SETTINGS) if (typeof env[key] === 'string') process.env[key] = env[key];

    const url = new URL(request.url);
    if (['/api/waitlist', '/api/waitlist/status', '/api/waitlist/clear'].includes(url.pathname)) return waitlist(request, env, url);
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

async function waitlist(request, env, url) {
  let body = {};
  if (request.method === 'POST') {
    try {
      body = await request.json();
    } catch {}
  }
  let out;
  try {
    out = await handleWaitlist({
      method: request.method,
      path: url.pathname,
      query: Object.fromEntries(url.searchParams),
      body,
      staffKey: env.WAITLIST_STAFF_KEY,
      providedKey: request.headers.get('x-staff-key'),
      store: d1Store(env.WAITLIST_DB),
    });
  } catch (err) {
    console.error(`[waitlist] unexpected: ${err?.name} ${err?.message}`);
    out = { status: 500, json: { ok: false, code: 'SERVER', message: 'Something went wrong on our end. Please try again.' } };
  }
  if (request.method === 'POST') console.log(`waitlist ${url.pathname} -> ${out.status}`);
  return Response.json(out.json, { status: out.status, headers: { 'cache-control': 'no-store' } });
}
