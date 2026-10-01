import { getEvent, publicEvent, bookableDates } from '../lib/catalog.js';

// The bookable nights and the full table catalog for one of them.
// Deliberately contains no availability.
export async function handle({ query, now = new Date() }) {
  const dates = bookableDates(now);
  if (!dates.length) {
    return { status: 404, json: { ok: false, message: 'Online booking is not open right now. Please text us to reserve.' } };
  }
  // An unknown or past date in the link falls back to the next open night.
  const date = dates.includes(query?.date) ? query.date : dates[0];
  return { status: 200, json: { ok: true, ...publicEvent(getEvent(date, now), dates) } };
}

export default async function handler(req, res) {
  const { status, json } = await handle({ query: req.query });
  res.status(status).json(json);
}
