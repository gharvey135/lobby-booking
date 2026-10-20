// GET  /api/waitlist?nights=1           nights a guest can pick (public)
// POST /api/waitlist                    guest joins (public)
// GET  /api/waitlist?night=YYYY-MM-DD   staff list for one night (staff key)
// POST /api/waitlist/status {id,status} staff marks seated / waiting / removed (staff key)
import { validateWaitlist, STATUSES } from '../lib/waitlist.js';
import { waitlistNights, currentNight, nightLabel } from '../lib/nights.js';

const staffOk = (key, staffKey) => Boolean(staffKey) && typeof key === 'string' && key === staffKey;
const DENIED = { status: 401, json: { ok: false, code: 'STAFF_KEY', message: 'Wrong or missing staff passcode.' } };
const nightsFor = (now) => waitlistNights(now).map((date) => ({ date, label: nightLabel(date, now) }));

export async function handle({ method, path, query = {}, body, staffKey, providedKey, store, now = new Date() }) {
  const input = body && typeof body === 'object' ? body : {};

  if (path === '/api/waitlist/status') {
    if (method !== 'POST') return { status: 405, json: { ok: false, message: 'Method not allowed' } };
    if (!staffOk(providedKey, staffKey)) return DENIED;
    const id = Number(input.id);
    if (!Number.isInteger(id) || !STATUSES.includes(input.status)) return { status: 400, json: { ok: false, message: 'Missing id or status.' } };
    return { status: 200, json: { ok: true, updated: await store.setStatus(id, input.status, now) } };
  }

  if (method === 'GET' && query.nights) return { status: 200, json: { ok: true, nights: nightsFor(now) } };

  if (method === 'GET') {
    if (!staffOk(providedKey, staffKey)) return DENIED;
    const nights = nightsFor(now);
    const dates = nights.map((n) => n.date);
    // Default to tonight if it is an open night, otherwise the next open night.
    const night = dates.includes(query.night) ? query.night : dates[0];
    const counts = await store.waitingCounts(dates);
    return {
      status: 200,
      json: {
        ok: true, now: now.toISOString(), currentNight: currentNight(now), night,
        nights: nights.map((n) => ({ ...n, waiting: counts[n.date] || 0 })),
        entries: night ? await store.listNight(night) : [],
      },
    };
  }

  if (method !== 'POST') return { status: 405, json: { ok: false, message: 'Method not allowed' } };

  // Honeypot: real guests never see or fill this field.
  if (input.website) return { status: 200, json: { ok: true } };

  const v = validateWaitlist(input, waitlistNights(now));
  if (!v.ok) return { status: 400, json: { ok: false, code: 'INVALID', fields: v.fields, message: 'Please check the highlighted fields.' } };

  // Signing up twice for the same night keeps the original place in line.
  const existing = await store.findWaiting(v.entry.night, v.entry.phone);
  const label = nightLabel(v.entry.night, now);
  if (existing) return { status: 200, json: { ok: true, alreadyOnList: true, firstName: existing.firstName, night: label } };

  const entry = await store.add(v.entry, now);
  return { status: 201, json: { ok: true, alreadyOnList: false, firstName: entry.firstName, night: label } };
}
