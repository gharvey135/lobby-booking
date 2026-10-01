import { reserve } from '../lib/reserve.js';
import { getClient } from '../lib/client.js';

// Collapses repeated taps that reach the same server instance into one attempt.
// Repeats that reach a different instance are caught by reserve()'s own check
// against Tablelist (same guest + same table + same night = same reservation).
const inFlight = new Map();

const GENERIC = { status: 500, json: { ok: false, code: 'SERVER', message: 'Something went wrong on our end. Nothing was booked. Please try again.' } };

export async function handle({ method, body }) {
  if (method !== 'POST') return { status: 405, json: { ok: false, message: 'Method not allowed' } };
  const input = body && typeof body === 'object' ? body : {};

  // Honeypot: real guests never see or fill this field.
  if (input.website) return { status: 200, json: { ok: true, reservation: null } };

  const key = typeof input.requestId === 'string' && input.requestId.length <= 64 ? input.requestId : null;
  if (key && inFlight.has(key)) return inFlight.get(key);

  const attempt = (async () => {
    try {
      return await reserve(input, {
        client: getClient(),
        notesInName: process.env.TABLELIST_NOTES_IN_NAME !== '0',
      });
    } catch (err) {
      console.error(`[reservations] unexpected: ${err?.kind || err?.name} ${err?.detail || err?.message}`);
      return GENERIC;
    }
  })();

  if (key) {
    inFlight.set(key, attempt);
    // Forget it once settled, so a deliberate "Try again" is a fresh attempt.
    attempt.finally(() => inFlight.delete(key));
  }
  return attempt;
}

export default async function handler(req, res) {
  let body = req.body;
  if (typeof body === 'string') {
    try {
      body = JSON.parse(body);
    } catch {
      body = {};
    }
  }
  const { status, json } = await handle({ method: req.method, body });
  res.status(status).json(json);
}
