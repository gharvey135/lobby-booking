import { getEvent, publicEvent, todayInVenue } from '../lib/catalog.js';

// The full table catalog for one event. Deliberately contains no availability.
export async function handle({ query }) {
  const event = getEvent(query?.event);
  if (!event || event.date < todayInVenue()) {
    return { status: 404, json: { ok: false, message: 'This booking link is no longer active. Please text us for a new one.' } };
  }
  return { status: 200, json: { ok: true, ...publicEvent(event) } };
}

export default async function handler(req, res) {
  const { status, json } = await handle({ query: req.query });
  res.status(status).json(json);
}
