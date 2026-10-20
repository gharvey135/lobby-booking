import { test } from 'node:test';
import assert from 'node:assert/strict';
import { handle } from '../api/waitlist.js';
import { memoryStore } from '../lib/waitlist.js';
import { currentNight, waitlistNights } from '../lib/nights.js';

const KEY = 'staff-secret';
// Tuesday 2026-10-20, 6pm in Austin. Open nights ahead: Thu 22, Fri 23, Sat 24, Thu 29, Fri 30, Sat 31.
const NOW = new Date('2026-10-20T23:00:00Z');
const FRI = '2026-10-23';
const SAT = '2026-10-24';
const guest = (over = {}) => ({ night: FRI, firstName: 'Ana', lastName: 'Diaz', phone: '(512) 555-0142', partySize: '6', bottles: '2', ...over });
const call = (store, args) => handle({ staffKey: KEY, store, path: '/api/waitlist', now: NOW, ...args });
const staffList = (store, night) => call(store, { method: 'GET', providedKey: KEY, query: night ? { night } : {} });

test('a night lasts until 3am the next morning in Austin', () => {
  // Saturday 1:30am CDT is still Friday night; 3:30am is Saturday.
  assert.equal(currentNight(new Date('2026-10-24T06:30:00Z')), FRI);
  assert.equal(currentNight(new Date('2026-10-24T08:30:00Z')), SAT);
  // At 1:30am Saturday, Friday is still offered first.
  assert.equal(waitlistNights(new Date('2026-10-24T06:30:00Z'))[0], FRI);
  assert.deepEqual(waitlistNights(NOW).slice(0, 6), ['2026-10-22', FRI, SAT, '2026-10-29', '2026-10-30', '2026-10-31']);
  assert.equal(waitlistNights(NOW).length, 24); // eight weeks of Thu/Fri/Sat
});

test('guests see the nights they can pick', async () => {
  const out = await call(memoryStore(), { method: 'GET', query: { nights: '1' } });
  assert.equal(out.json.nights[1].date, FRI);
  assert.equal(out.json.nights[1].label, 'Fri, Oct 23');
});

test('staff list is per night, oldest first', async () => {
  const store = memoryStore();
  const t = (m) => new Date(NOW.getTime() + m * 60000);
  await call(store, { method: 'POST', body: guest({ firstName: 'Late', phone: '5125550003' }), now: t(30) });
  await call(store, { method: 'POST', body: guest({ firstName: 'First', phone: '5125550001' }), now: t(5) });
  await call(store, { method: 'POST', body: guest({ firstName: 'Mid', phone: '5125550002', bottles: '4+' }), now: t(10) });
  await call(store, { method: 'POST', body: guest({ firstName: 'Sat', phone: '5125550004', night: SAT }), now: t(1) });

  const fri = await staffList(store, FRI);
  assert.deepEqual(fri.json.entries.map((e) => e.firstName), ['First', 'Mid', 'Late']);
  assert.equal(fri.json.entries[1].bottles, '4+');
  assert.equal(fri.json.nights.find((n) => n.date === FRI).waiting, 3);
  assert.equal(fri.json.nights.find((n) => n.date === SAT).waiting, 1);
  assert.deepEqual((await staffList(store, SAT)).json.entries.map((e) => e.firstName), ['Sat']);
  // With no night chosen the list opens on the next open night (Thursday here).
  assert.equal((await staffList(store)).json.night, '2026-10-22');
});

test('seated checkbox moves a guest out of line, and unchecking puts them back in their place', async () => {
  const store = memoryStore();
  await call(store, { method: 'POST', body: guest({ firstName: 'A', phone: '5125550001' }), now: new Date(NOW.getTime() + 1000) });
  await call(store, { method: 'POST', body: guest({ firstName: 'B', phone: '5125550002' }), now: new Date(NOW.getTime() + 2000) });
  await call(store, { method: 'POST', path: '/api/waitlist/status', body: { id: 1, status: 'seated' }, providedKey: KEY });
  let out = await staffList(store, FRI);
  assert.deepEqual(out.json.entries.map((e) => [e.firstName, e.status]), [['A', 'seated'], ['B', 'waiting']]);
  assert.equal(out.json.nights.find((n) => n.date === FRI).waiting, 1);
  assert.ok(out.json.entries[0].seatedAt);

  await call(store, { method: 'POST', path: '/api/waitlist/status', body: { id: 1, status: 'waiting' }, providedKey: KEY });
  out = await staffList(store, FRI);
  assert.deepEqual(out.json.entries.map((e) => [e.firstName, e.status]), [['A', 'waiting'], ['B', 'waiting']]);
});

test('remove hides a guest, and undo puts them back in their place', async () => {
  const store = memoryStore();
  await call(store, { method: 'POST', body: guest() });
  await call(store, { method: 'POST', path: '/api/waitlist/status', body: { id: 1, status: 'removed' }, providedKey: KEY });
  assert.equal((await staffList(store, FRI)).json.entries.length, 0);
  await call(store, { method: 'POST', path: '/api/waitlist/status', body: { id: 1, status: 'waiting' }, providedKey: KEY });
  assert.equal((await staffList(store, FRI)).json.entries[0].firstName, 'Ana');
});

test('staff list and status changes need the passcode', async () => {
  const store = memoryStore();
  await call(store, { method: 'POST', body: guest() });
  assert.equal((await call(store, { method: 'GET' })).status, 401);
  assert.equal((await call(store, { method: 'GET', providedKey: 'wrong' })).status, 401);
  assert.equal((await handle({ method: 'GET', store, path: '/api/waitlist', now: NOW })).status, 401);
  assert.equal((await call(store, { method: 'POST', path: '/api/waitlist/status', body: { id: 1, status: 'seated' } })).status, 401);
  assert.equal(store.rows[0].status, 'waiting');
});

test('same phone, same night keeps the original place; a different night is a new entry', async () => {
  const store = memoryStore();
  await call(store, { method: 'POST', body: guest() });
  const again = await call(store, { method: 'POST', body: guest({ phone: '512-555-0142', partySize: '8' }) });
  assert.equal(again.json.alreadyOnList, true);
  const sat = await call(store, { method: 'POST', body: guest({ night: SAT }) });
  assert.equal(sat.json.alreadyOnList, false);
  assert.equal(store.rows.length, 2);
});

test('rejects missing fields and nights that are closed or past', async () => {
  const store = memoryStore();
  const out = await call(store, { method: 'POST', body: { night: '2026-10-21', firstName: ' ', lastName: '', phone: '123', partySize: '0', bottles: '5' } });
  assert.equal(out.status, 400);
  assert.deepEqual(Object.keys(out.json.fields).sort(), ['bottles', 'firstName', 'lastName', 'night', 'partySize', 'phone']);
  assert.equal((await call(store, { method: 'POST', body: guest({ night: '2026-10-17' }) })).status, 400);
  assert.equal(store.rows.length, 0);
});

test('honeypot submissions are silently dropped', async () => {
  const store = memoryStore();
  const out = await call(store, { method: 'POST', body: guest({ website: 'spam.example' }) });
  assert.equal(out.json.ok, true);
  assert.equal(store.rows.length, 0);
});
