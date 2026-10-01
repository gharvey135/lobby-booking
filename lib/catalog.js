import { venue, categories, floorPlans, schedule } from '../config/venue.js';

const DAY = 86_400_000;
// Noon UTC keeps the calendar day stable in any timezone.
const atNoon = (isoDate) => new Date(`${isoDate}T12:00:00Z`);
const fmt = (isoDate, options) => atNoon(isoDate).toLocaleDateString('en-US', { ...options, timeZone: 'UTC' });

export function todayInVenue(now = new Date()) {
  return now.toLocaleDateString('en-CA', { timeZone: venue.timezone });
}

export const dateLabel = (isoDate) => fmt(isoDate, { weekday: 'long', month: 'long', day: 'numeric' });

// Every night a guest may book, soonest first, as YYYY-MM-DD.
export function bookableDates(now = new Date()) {
  const today = todayInVenue(now);
  const dates = new Set();
  for (let i = 0; i < schedule.weeksAhead * 7; i++) {
    const d = new Date(atNoon(today).getTime() + i * DAY);
    if (schedule.openWeekdays.includes(d.getUTCDay())) dates.add(d.toISOString().slice(0, 10));
  }
  for (const d of schedule.extraDates) if (d >= today) dates.add(d);
  for (const d of schedule.closedDates) dates.delete(d);
  return [...dates].sort();
}

// One night's catalog, or null if that date cannot be booked.
export function getEvent(date, now = new Date()) {
  if (typeof date !== 'string' || !bookableDates(now).includes(date)) return null;
  const night = schedule.nights[date] || {};
  const plan = floorPlans[night.floorPlan || schedule.floorPlan];
  const tables = plan.tables
    .map((t) => ({ ...t, ...(night.tableOverrides?.[t.localId] || {}) }))
    .filter((t) => t.active);
  return { id: date, date, title: night.title || '', doors: night.doors || schedule.doors, idSet: night.idSet, plan, tables };
}

// What the browser is allowed to see: no Tablelist identifiers.
export function publicTable(t) {
  const { tablelistIds, tablelistName, active, ...rest } = t;
  return rest;
}

export function publicEvent(event, dates) {
  return {
    venue,
    categories,
    dates: dates.map((d) => ({
      date: d,
      weekday: fmt(d, { weekday: 'short' }),
      day: fmt(d, { month: 'short', day: 'numeric' }),
      title: schedule.nights[d]?.title || '',
    })),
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
