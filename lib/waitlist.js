// Waitlist for sold-out nights: validation plus two interchangeable stores.
// The Worker uses the D1 store; tests and the local dev server use memory.
import { normalizePhone } from './validate.js';

export const BOTTLE_OPTIONS = ['1', '2', '3', '4+'];
export const STATUSES = ['waiting', 'seated', 'removed'];
const clean = (v, max) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

export function validateWaitlist(input, nights) {
  const fields = {};
  const firstName = clean(input.firstName, 40);
  const lastName = clean(input.lastName, 40);
  const phone = normalizePhone(input.phone);
  const partySize = /^\d{1,3}$/.test(String(input.partySize ?? '').trim()) ? Number(input.partySize) : NaN;
  const bottles = String(input.bottles ?? '');
  const night = String(input.night ?? '');

  if (!nights.includes(night)) fields.night = 'Please choose the night you want a table.';
  if (!firstName) fields.firstName = 'Please enter your first name.';
  if (!lastName) fields.lastName = 'Please enter your last name.';
  if (!clean(input.phone, 30)) fields.phone = 'Please enter your phone number.';
  else if (!phone) fields.phone = 'Please enter a valid phone number.';
  if (!Number.isInteger(partySize) || partySize < 1 || partySize > 100) fields.partySize = 'Please enter how many people are in your group.';
  if (!BOTTLE_OPTIONS.includes(bottles)) fields.bottles = 'Please choose a bottle commitment.';

  return { ok: Object.keys(fields).length === 0, fields, entry: { night, firstName, lastName, phone, partySize, bottles } };
}

const toEntry = (r) => ({
  id: r.id, night: r.night, createdAt: r.created_at, firstName: r.first_name, lastName: r.last_name,
  phone: r.phone, partySize: r.party_size, bottles: r.bottles, status: r.status, seatedAt: r.seated_at,
});

export function d1Store(db) {
  return {
    async findWaiting(night, phone) {
      const r = await db.prepare("SELECT * FROM waitlist WHERE status = 'waiting' AND night = ? AND phone = ? LIMIT 1").bind(night, phone).first();
      return r ? toEntry(r) : null;
    },
    async add(e, now) {
      const r = await db
        .prepare('INSERT INTO waitlist (night, created_at, first_name, last_name, phone, party_size, bottles) VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING *')
        .bind(e.night, now.toISOString(), e.firstName, e.lastName, e.phone, e.partySize, e.bottles)
        .first();
      return toEntry(r);
    },
    // Everyone still waiting, any night, in sign-up order.
    async listWaiting() {
      const { results } = await db.prepare("SELECT * FROM waitlist WHERE status = 'waiting' ORDER BY created_at, id").all();
      return results.map(toEntry);
    },
    // Clears tonight and any earlier night; future nights are kept.
    async clearWaiting(now, throughNight) {
      const { meta } = await db
        .prepare("UPDATE waitlist SET status = 'removed', removed_at = ? WHERE status = 'waiting' AND (night IS NULL OR night <= ?)")
        .bind(now.toISOString(), throughNight)
        .run();
      return meta.changes;
    },
    // Waiting and seated guests for one night, in sign-up order.
    async listNight(night) {
      const { results } = await db.prepare("SELECT * FROM waitlist WHERE night = ? AND status IN ('waiting', 'seated') ORDER BY created_at, id").bind(night).all();
      return results.map(toEntry);
    },
    async waitingCounts(nights) {
      if (!nights.length) return {};
      const { results } = await db
        .prepare(`SELECT night, COUNT(*) AS n FROM waitlist WHERE status = 'waiting' AND night IN (${nights.map(() => '?').join(',')}) GROUP BY night`)
        .bind(...nights)
        .all();
      return Object.fromEntries(results.map((r) => [r.night, r.n]));
    },
    async setStatus(id, status, now) {
      const seatedAt = status === 'seated' ? now.toISOString() : null;
      const removedAt = status === 'removed' ? now.toISOString() : null;
      const { meta } = await db.prepare('UPDATE waitlist SET status = ?, seated_at = ?, removed_at = ? WHERE id = ?').bind(status, seatedAt, removedAt, id).run();
      return meta.changes > 0;
    },
  };
}

export function memoryStore() {
  const rows = [];
  const byQueue = (a, b) => a.createdAt.localeCompare(b.createdAt) || a.id - b.id;
  return {
    rows,
    async findWaiting(night, phone) {
      return rows.find((r) => r.status === 'waiting' && r.night === night && r.phone === phone) || null;
    },
    async add(e, now) {
      const row = { id: rows.length + 1, createdAt: now.toISOString(), status: 'waiting', seatedAt: null, ...e };
      rows.push(row);
      return row;
    },
    async listWaiting() {
      return rows.filter((r) => r.status === 'waiting').sort(byQueue).map((r) => ({ ...r }));
    },
    async clearWaiting(now, throughNight) {
      let n = 0;
      for (const r of rows) if (r.status === 'waiting' && (!r.night || r.night <= throughNight)) { r.status = 'removed'; n++; }
      return n;
    },
    async listNight(night) {
      return rows.filter((r) => r.night === night && r.status !== 'removed').sort(byQueue).map((r) => ({ ...r }));
    },
    async waitingCounts(nights) {
      const out = {};
      for (const r of rows) if (r.status === 'waiting' && nights.includes(r.night)) out[r.night] = (out[r.night] || 0) + 1;
      return out;
    },
    async setStatus(id, status, now) {
      const r = rows.find((x) => x.id === id);
      if (!r) return false;
      r.status = status;
      r.seatedAt = status === 'seated' ? now.toISOString() : null;
      return true;
    },
  };
}
