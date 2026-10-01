import { getEvent, publicEvent, bookableDates } from '../lib/catalog.js';
import { mode } from '../lib/client.js';

// The bookable nights and the full table catalog for one of them.
// Deliberately contains no availability.
export async function handle({ query, now = new Date() }) {
  const dates = bookableDates(now);
  if (!dates.length) {
    return { status: 404, json: { ok: false, message: 'Online booking is not open right now. Please text us to reserve.' } };
  }
  // An unknown or past date in the link falls back to the next open night.
  const date = dates.includes(query?.date) ? query.date : dates[0];
  // testMode lets the page warn that bookings are going to the pretend Tablelist.
  return { status: 200, json: { ok: true, testMode: mode() === 'mock', ...publicEvent(getEvent(date, now), dates) } };
}

export default async function handler(req, res) {
  const { status, json } = await handle({ query: req.query });
  res.status(status).json(json);
}
