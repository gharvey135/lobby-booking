// POST /api/waitlist            guest joins (public)
// GET  /api/waitlist            staff list, oldest first (needs staff key)
// POST /api/waitlist/remove     staff removes one entry (needs staff key)
import { validateWaitlist } from '../lib/waitlist.js';

const staffOk = (key, staffKey) => Boolean(staffKey) && typeof key === 'string' && key === staffKey;
const DENIED = { status: 401, json: { ok: false, code: 'STAFF_KEY', message: 'Wrong or missing staff passcode.' } };

export async function handle({ method, path, body, staffKey, providedKey, store, now = new Date() }) {
  const input = body && typeof body === 'object' ? body : {};

  if (path === '/api/waitlist/remove') {
    if (method !== 'POST') return { status: 405, json: { ok: false, message: 'Method not allowed' } };
    if (!staffOk(providedKey, staffKey)) return DENIED;
    const id = Number(input.id);
    if (!Number.isInteger(id)) return { status: 400, json: { ok: false, message: 'Missing id.' } };
    return { status: 200, json: { ok: true, removed: await store.remove(id, now) } };
  }

  if (method === 'GET') {
    if (!staffOk(providedKey, staffKey)) return DENIED;
    return { status: 200, json: { ok: true, now: now.toISOString(), entries: await store.listWaiting() } };
  }

  if (method !== 'POST') return { status: 405, json: { ok: false, message: 'Method not allowed' } };

  // Honeypot: real guests never see or fill this field.
  if (input.website) return { status: 200, json: { ok: true } };

  const v = validateWaitlist(input);
  if (!v.ok) return { status: 400, json: { ok: false, code: 'INVALID', fields: v.fields, message: 'Please check the highlighted fields.' } };

  // Signing up twice keeps the original place in line.
  const existing = await store.findWaitingByPhone(v.entry.phone);
  if (existing) return { status: 200, json: { ok: true, alreadyOnList: true, firstName: existing.firstName } };

  const entry = await store.add(v.entry, now);
  return { status: 201, json: { ok: true, alreadyOnList: false, firstName: entry.firstName } };
}
