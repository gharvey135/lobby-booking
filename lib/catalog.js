import { venue, categories, floorPlans, events, defaultEventId } from '../config/venue.js';

export function getEvent(eventId) {
  const id = eventId || defaultEventId;
  const event = events[id];
  if (!event) return null;
  const plan = floorPlans[event.floorPlan];
  const tables = plan.tables
    .map((t) => ({ ...t, ...(event.tableOverrides?.[t.localId] || {}) }))
    .filter((t) => t.active);
  return { id, ...event, plan, tables };
}

export function dateLabel(isoDate) {
  // Noon UTC keeps the calendar day stable in any timezone.
  return new Date(`${isoDate}T12:00:00Z`).toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    timeZone: 'UTC',
  });
}

export function todayInVenue(now = new Date()) {
  return now.toLocaleDateString('en-CA', { timeZone: venue.timezone });
}

// What the browser is allowed to see: no Tablelist identifiers.
export function publicTable(t) {
  const { tablelistIds, tablelistName, active, ...rest } = t;
  return rest;
}

export function publicEvent(event) {
  return {
    venue,
    categories,
    event: {
      id: event.id,
      title: event.title,
      date: event.date,
      dateLabel: dateLabel(event.date),
      doors: event.doors,
    },
    plan: {
      width: event.plan.width,
      height: event.plan.height,
      fixtures: event.plan.fixtures,
      tables: event.tables.map(publicTable),
    },
  };
}
