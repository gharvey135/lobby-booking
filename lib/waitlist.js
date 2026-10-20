// Waitlist for sold-out nights: validation plus two interchangeable stores.
// The Worker uses the D1 store; tests and the local dev server use memory.
import { normalizePhone } from './validate.js';

export const BOTTLE_OPTIONS = ['1', '2', '3', '4+'];
const clean = (v, max) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

export function validateWaitlist(input) {
  const fields = {};
  const firstName = clean(input.firstName, 40);
  const lastName = clean(input.lastName, 40);
  const phone = normalizePhone(input.phone);
  const partySize = /^\d{1,3}$/.test(String(input.partySize ?? '').trim()) ? Number(input.partySize) : NaN;
  const bottles = String(input.bottles ?? '');

  if (!firstName) fields.firstName = 'Please enter your first name.';
  if (!lastName) fields.lastName = 'Please enter your last name.';
  if (!clean(input.phone, 30)) fields.phone = 'Please enter your phone number.';
  else if (!phone) fields.phone = 'Please enter a valid phone number.';
  if (!Number.isInteger(partySize) || partySize < 1 || partySize > 100) fields.partySize = 'Please enter how many people are in your group.';
  if (!BOTTLE_OPTIONS.includes(bottles)) fields.bottles = 'Please choose a bottle commitment.';

  return { ok: Object.keys(fields).length === 0, fields, entry: { firstName, lastName, phone, partySize, bottles } };
}

const toEntry = (r) => ({
  id: r.id, createdAt: r.created_at, firstName: r.first_name, lastName: r.last_name,
  phone: r.phone, partySize: r.party_size, bottles: r.bottles,
});

export function d1Store(db) {
  return {
    async findWaitingByPhone(phone) {
      const r = await db.prepare("SELECT * FROM waitlist WHERE status = 'waiting' AND phone = ? LIMIT 1").bind(phone).first();
      return r ? toEntry(r) : null;
    },
    async add(e, now) {
      const r = await db
        .prepare('INSERT INTO waitlist (created_at, first_name, last_name, phone, party_size, bottles) VALUES (?, ?, ?, ?, ?, ?) RETURNING *')
        .bind(now.toISOString(), e.firstName, e.lastName, e.phone, e.partySize, e.bottles)
        .first();
      return toEntry(r);
    },
    async listWaiting() {
      const { results } = await db.prepare("SELECT * FROM waitlist WHERE status = 'waiting' ORDER BY created_at, id").all();
      return results.map(toEntry);
    },
    async remove(id, now) {
      const { meta } = await db.prepare("UPDATE waitlist SET status = 'removed', removed_at = ? WHERE id = ? AND status = 'waiting'").bind(now.toISOString(), id).run();
      return meta.changes > 0;
    },
  };
}

export function memoryStore() {
  const rows = [];
  return {
    rows,
    async findWaitingByPhone(phone) {
      return rows.find((r) => r.status === 'waiting' && r.phone === phone) || null;
    },
    async add(e, now) {
      const row = { id: rows.length + 1, createdAt: now.toISOString(), status: 'waiting', ...e };
      rows.push(row);
      return row;
    },
    async listWaiting() {
      return rows
        .filter((r) => r.status === 'waiting')
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id - b.id)
        .map(({ status, ...r }) => r);
    },
    async remove(id) {
      const r = rows.find((x) => x.id === id && x.status === 'waiting');
      if (r) r.status = 'removed';
      return Boolean(r);
    },
  };
}
