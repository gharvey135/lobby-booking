// Club nights for the waitlist. A night keeps its date until 3am the next
// morning in Austin, so 1am Saturday is still Friday night.
import { venue, schedule } from '../config/venue.js';

export const NIGHT_ENDS_HOUR = 3;
export const WAITLIST_WEEKS_AHEAD = 8;
const DAY = 86_400_000;
const atNoon = (d) => new Date(`${d}T12:00:00Z`);

// The night it is right now, as YYYY-MM-DD (any weekday, open or not).
export function currentNight(now = new Date()) {
  return new Date(now.getTime() - NIGHT_ENDS_HOUR * 3_600_000).toLocaleDateString('en-CA', { timeZone: venue.timezone });
}

// Open nights a guest can join the waitlist for, soonest first.
export function waitlistNights(now = new Date()) {
  const first = currentNight(now);
  const last = new Date(atNoon(first).getTime() + (WAITLIST_WEEKS_AHEAD * 7 - 1) * DAY).toISOString().slice(0, 10);
  const dates = new Set();
  for (let d = first; d <= last; d = new Date(atNoon(d).getTime() + DAY).toISOString().slice(0, 10)) {
    if (schedule.openWeekdays.includes(atNoon(d).getUTCDay())) dates.add(d);
  }
  for (const d of schedule.extraDates) if (d >= first && d <= last) dates.add(d);
  for (const d of schedule.closedDates) dates.delete(d);
  // Test switch for the review link only: makes tonight bookable on any weekday.
  if (process.env.WAITLIST_OPEN_TONIGHT === '1') dates.add(first);
  return [...dates].sort();
}

export function nightLabel(date, now = new Date()) {
  const label = atNoon(date).toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric' });
  return date === currentNight(now) ? `Tonight · ${label}` : label;
}
