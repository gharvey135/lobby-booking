import { test } from 'node:test';
import assert from 'node:assert/strict';
import { handle } from '../api/waitlist.js';
import { memoryStore } from '../lib/waitlist.js';

const KEY = 'staff-secret';
const guest = (over = {}) => ({ firstName: 'Ana', lastName: 'Diaz', phone: '(512) 555-0142', partySize: '6', bottles: '2', ...over });
const call = (store, args) => handle({ staffKey: KEY, store, path: '/api/waitlist', ...args });

test('guest joins, staff sees list oldest first', async () => {
  const store = memoryStore();
  const t = (m) => new Date(Date.UTC(2026, 9, 24, 3, m));
  // Insert out of order to prove sorting is by timestamp, not insertion.
  assert.equal((await call(store, { method: 'POST', body: guest({ firstName: 'Late', phone: '5125550003' }), now: t(30) })).status, 201);
  assert.equal((await call(store, { method: 'POST', body: guest({ firstName: 'First', phone: '5125550001' }), now: t(5) })).status, 201);
  assert.equal((await call(store, { method: 'POST', body: guest({ firstName: 'Mid', phone: '5125550002', bottles: '4+' }), now: t(10) })).status, 201);

  const out = await call(store, { method: 'GET', providedKey: KEY });
  assert.deepEqual(out.json.entries.map((e) => e.firstName), ['First', 'Mid', 'Late']);
  const mid = out.json.entries[1];
  assert.equal(mid.phone, '+15125550002');
  assert.equal(mid.partySize, 6);
  assert.equal(mid.bottles, '4+');
});

test('staff list and remove need the passcode', async () => {
  const store = memoryStore();
  await call(store, { method: 'POST', body: guest() });
  assert.equal((await call(store, { method: 'GET' })).status, 401);
  assert.equal((await call(store, { method: 'GET', providedKey: 'wrong' })).status, 401);
  assert.equal((await handle({ method: 'GET', store, path: '/api/waitlist', providedKey: undefined, staffKey: undefined })).status, 401);
  assert.equal((await call(store, { method: 'POST', path: '/api/waitlist/remove', body: { id: 1 } })).status, 401);
  assert.equal(store.rows[0].status, 'waiting');
});

test('remove takes a guest off the list', async () => {
  const store = memoryStore();
  await call(store, { method: 'POST', body: guest() });
  await call(store, { method: 'POST', body: guest({ firstName: 'Bo', phone: '5125550199' }) });
  const r = await call(store, { method: 'POST', path: '/api/waitlist/remove', body: { id: 1 }, providedKey: KEY });
  assert.equal(r.json.removed, true);
  const out = await call(store, { method: 'GET', providedKey: KEY });
  assert.deepEqual(out.json.entries.map((e) => e.firstName), ['Bo']);
});

test('signing up twice keeps the original place', async () => {
  const store = memoryStore();
  await call(store, { method: 'POST', body: guest() });
  const again = await call(store, { method: 'POST', body: guest({ phone: '512-555-0142', partySize: '8' }) });
  assert.equal(again.json.alreadyOnList, true);
  assert.equal(store.rows.length, 1);
});

test('rejects missing or invalid fields', async () => {
  const store = memoryStore();
  const out = await call(store, { method: 'POST', body: { firstName: ' ', lastName: '', phone: '123', partySize: '0', bottles: '5' } });
  assert.equal(out.status, 400);
  assert.deepEqual(Object.keys(out.json.fields).sort(), ['bottles', 'firstName', 'lastName', 'partySize', 'phone']);
  assert.equal(store.rows.length, 0);
});

test('honeypot submissions are silently dropped', async () => {
  const store = memoryStore();
  const out = await call(store, { method: 'POST', body: guest({ website: 'spam.example' }) });
  assert.equal(out.json.ok, true);
  assert.equal(store.rows.length, 0);
});
