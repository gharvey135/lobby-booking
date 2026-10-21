// GET  /api/waitlist?nights=1           nights a guest can pick (public)
// POST /api/waitlist                    guest joins (public)
// GET  /api/waitlist                    staff list: everyone waiting, oldest first (staff key)
// POST /api/waitlist/status {id,status} staff removes / restores one guest (staff key)
// POST /api/waitlist/clear              staff clears everyone, every night (staff key)
import { validateWaitlist, STATUSES } from '../lib/waitlist.js';
import { waitlistNights, nightLabel, currentNight } from '../lib/nights.js';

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

  if (path === '/api/waitlist/clear') {
    if (method !== 'POST') return { status: 405, json: { ok: false, message: 'Method not allowed' } };
    if (!staffOk(providedKey, staffKey)) return DENIED;
    return { status: 200, json: { ok: true, cleared: await store.clearWaiting(now) } };
  }

  if (method === 'GET' && query.nights) return { status: 200, json: { ok: true, nights: nightsFor(now) } };

  if (method === 'GET') {
    if (!staffOk(providedKey, staffKey)) return DENIED;
    const tonight = currentNight(now);
    // section: 'tonight' | 'future' | 'past' (a past night nobody cleared).
    // sameDay: they signed up on the night they asked for, so a wait timer makes sense.
    const entries = (await store.listWaiting()).map((e) => ({
      ...e,
      nightLabel: e.night ? nightLabel(e.night, now) : '',
      section: !e.night || e.night < tonight ? 'past' : e.night === tonight ? 'tonight' : 'future',
      sameDay: Boolean(e.night) && currentNight(new Date(e.createdAt)) === e.night,
    }));
    const openTonight = waitlistNights(now).includes(tonight);
    return { status: 200, json: { ok: true, now: now.toISOString(), tonight, openTonight, tonightLabel: nightLabel(tonight, now), entries } };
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
