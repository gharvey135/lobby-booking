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
const staffList = (store) => call(store, { method: 'GET', providedKey: KEY });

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

test('staff list is one list of every night, oldest sign-up first, with the chosen date', async () => {
  const store = memoryStore();
  const t = (m) => new Date(NOW.getTime() + m * 60000);
  await call(store, { method: 'POST', body: guest({ firstName: 'Late', phone: '5125550003' }), now: t(30) });
  await call(store, { method: 'POST', body: guest({ firstName: 'First', phone: '5125550001' }), now: t(5) });
  await call(store, { method: 'POST', body: guest({ firstName: 'Mid', phone: '5125550002', bottles: '4+', night: SAT }), now: t(10) });

  const out = await staffList(store);
  assert.deepEqual(out.json.entries.map((e) => e.firstName), ['First', 'Mid', 'Late']);
  assert.equal(out.json.entries[1].night, SAT);
  assert.equal(out.json.entries[1].nightLabel, 'Sat, Oct 24');
  assert.equal(out.json.entries[1].bottles, '4+');
  assert.ok(out.json.entries[0].createdAt);
});

test('remove hides a guest, and undo puts them back in their place', async () => {
  const store = memoryStore();
  await call(store, { method: 'POST', body: guest({ firstName: 'A', phone: '5125550001' }), now: new Date(NOW.getTime() + 1000) });
  await call(store, { method: 'POST', body: guest({ firstName: 'B', phone: '5125550002' }), now: new Date(NOW.getTime() + 2000) });
  await call(store, { method: 'POST', path: '/api/waitlist/status', body: { id: 1, status: 'removed' }, providedKey: KEY });
  assert.deepEqual((await staffList(store)).json.entries.map((e) => e.firstName), ['B']);
  await call(store, { method: 'POST', path: '/api/waitlist/status', body: { id: 1, status: 'waiting' }, providedKey: KEY });
  assert.deepEqual((await staffList(store)).json.entries.map((e) => e.firstName), ['A', 'B']);
});

test('sections: tonight vs future; timer only for same-day sign-ups', async () => {
  const store = memoryStore();
  // Friday 2026-10-23, 11pm in Austin, and 1am Saturday (still Friday night).
  const fri11pm = new Date('2026-10-24T04:00:00Z');
  const sat1am = new Date('2026-10-24T06:00:00Z');
  await call(store, { method: 'POST', body: guest({ firstName: 'Early', phone: '5125550001' }), now: NOW }); // Tue, for Fri
  await call(store, { method: 'POST', body: guest({ firstName: 'Same', phone: '5125550002' }), now: fri11pm });
  await call(store, { method: 'POST', body: guest({ firstName: 'Next', phone: '5125550003', night: SAT }), now: fri11pm });

  const out = await call(store, { method: 'GET', providedKey: KEY, now: sat1am });
  const by = Object.fromEntries(out.json.entries.map((e) => [e.firstName, e]));
  assert.equal(out.json.tonight, FRI);
  assert.equal(by.Early.section, 'tonight');
  assert.equal(by.Early.sameDay, false); // signed up Tuesday: no timer
  assert.equal(by.Same.section, 'tonight');
  assert.equal(by.Same.sameDay, true);
  assert.equal(by.Next.section, 'future');
});

test('refresh clears everyone on every night, and needs the passcode', async () => {
  const store = memoryStore();
  const fri10pm = new Date('2026-10-24T03:00:00Z');
  await call(store, { method: 'POST', body: guest(), now: fri10pm });
  await call(store, { method: 'POST', body: guest({ phone: '5125550002', night: SAT }), now: fri10pm });
  assert.equal((await call(store, { method: 'POST', path: '/api/waitlist/clear', now: fri10pm })).status, 401);
  const out = await call(store, { method: 'POST', path: '/api/waitlist/clear', providedKey: KEY, now: fri10pm });
  assert.equal(out.json.cleared, 2);
  assert.equal((await call(store, { method: 'GET', providedKey: KEY, now: fri10pm })).json.entries.length, 0);
  assert.equal(store.rows.length, 2); // kept, just not waiting
});

test('closed nights cannot be picked and are flagged closed for staff', async () => {
  const store = memoryStore();
  // NOW is a Tuesday: not offered to guests, rejected if sent anyway.
  assert.ok(!waitlistNights(NOW).includes('2026-10-20'));
  assert.equal((await call(store, { method: 'POST', body: guest({ night: '2026-10-20' }) })).status, 400);
  assert.equal((await staffList(store)).json.openTonight, false);
  const fri = new Date('2026-10-24T03:00:00Z');
  assert.equal((await call(store, { method: 'GET', providedKey: KEY, now: fri })).json.openTonight, true);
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
