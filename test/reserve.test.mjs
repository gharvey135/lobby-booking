// Critical reservation flow, run against a fake Tablelist whose record shape
// matches the real API. `npm test` — no network, no dependencies.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { reserve, buildTablelistBody } from '../lib/reserve.js';
import { handle } from '../api/reservations.js';
import { handle as handleEvent } from '../api/event.js';
import { TablelistError } from '../lib/tablelist.js';
import { resetMock } from '../lib/mock.js';
import { normalizePhone } from '../lib/validate.js';
import { getEvent, bookableDates } from '../lib/catalog.js';

const NOW = new Date('2026-10-01T18:00:00Z');
const EVENT = '2026-10-09'; // a Friday, eight days after NOW
// Tests that go through the API routes use the real clock, so they need a real upcoming night.
const SOON = bookableDates()[1];
const F1 = '6fd1087e43f1329e';
const quiet = { error() {} };

const guest = (over = {}) => ({
  date: EVENT, tableId: 'F1', firstName: 'Georgia', lastName: 'Smith',
  phone: '(512) 555-0142', partySize: 6, notes: 'Birthday celebration', plannedBottles: 4, ...over,
});

// Fake Tablelist. `hooks` let a test inject a rival booking or a failure.
function fake(hooks = {}) {
  const rows = [];
  let n = 0;
  const calls = { list: 0, create: 0, cancel: [] };
  const add = (r) => (rows.push({ id: `id${++n}`, type: 'TABLE', status: 'CONFIRMED', date: '2026-10-09T06:00:00.000Z', created: `2026-10-01T18:00:0${n}.000Z`, ...r }), rows.at(-1));
  return {
    rows, calls, add,
    async listTableReservations() {
      calls.list++;
      if (hooks.list) await hooks.list(calls.list);
      return rows.map((r) => ({ ...r }));
    },
    async createTableReservation(body) {
      calls.create++;
      if (hooks.beforeCreate) await hooks.beforeCreate({ add, body });
      const row = add({ ...body, date: `${hooks.storeDate || body.date}T06:00:00.000Z` });
      if (hooks.afterCreate) await hooks.afterCreate({ add, row });
      return { ...row };
    },
    async cancelReservation(id) {
      calls.cancel.push(id);
      if (hooks.cancel) await hooks.cancel();
      rows.find((r) => r.id === id).status = 'CANCELLED';
    },
  };
}
const run = (input, client) => reserve(input, { client, now: NOW, log: quiet });
const other = (tableId, name, extra = {}) => ({ firstName: 'Other', lastName: 'Party', phone: '+15125559999', tables: [{ id: tableId, name }], ...extra });

test('1. normal booking: creates one Tablelist reservation with the verified body', async () => {
  const c = fake();
  const r = await run(guest(), c);
  assert.equal(r.status, 200);
  assert.equal(r.json.reservation.tableName, 'Table F1');
  assert.equal(r.json.reservation.bottleMinimum, 2);
  assert.equal(r.json.reservation.dateLabel, 'Friday, October 9');
  assert.equal(c.calls.create, 1);
  const sent = c.rows[0];
  assert.deepEqual(sent.tables, [{ id: F1, name: 'F1' }]);
  assert.equal(sent.phone, '+15125550142');
  assert.equal(sent.guestsExpected, 6);
  assert.match(sent.name, /^Georgia Smith \(party of 6; plans 4 btl; ref [A-Z0-9]{6}; Birthday celebration\)$/);
  assert.equal(r.json.reservation.reference, sent.name.match(/ref (\w{6})/)[1], 'guest and staff see the same reference');
});

test('request body contains only documented Tablelist fields', () => {
  const event = getEvent(EVENT, NOW);
  const body = buildTablelistBody(event, [event.tables[0]], { firstName: 'A', lastName: 'B', phone: '+15125550142', partySize: 2, notes: '', plannedBottles: null });
  const documented = ['date', 'type', 'name', 'firstName', 'lastName', 'email', 'phone', 'administrativeArea', 'assignedTo', 'tables', 'guestsExpected'];
  for (const k of Object.keys(body)) assert.ok(documented.includes(k), `${k} is not a documented field`);
  assert.equal(body.name, 'A B (party of 2)');
});

test('2. table already taken: no create, conflict lists the real alternatives, then rebook succeeds', async () => {
  const c = fake();
  c.add(other(F1, 'F1'));
  c.add(other('9693d30168edc6b6', 'DJ1'));
  const r = await run(guest(), c);
  assert.equal(r.status, 409);
  assert.equal(r.json.code, 'TABLE_UNAVAILABLE');
  assert.equal(r.json.message, 'That table was just reserved. Please choose another table.');
  assert.equal(c.calls.create, 0);
  assert.ok(!r.json.availableTableIds.includes('F1'));
  assert.ok(!r.json.availableTableIds.includes('DJ1'));
  assert.equal(r.json.availableTableIds.length, 12);

  const again = await run(guest({ tableId: r.json.availableTableIds[0] }), c);
  assert.equal(again.status, 200);
  assert.equal(c.calls.create, 1);
});

test('2b. race: rival books between our check and our create -> ours is cancelled, guest sees conflict', async () => {
  const c = fake({ beforeCreate: ({ add }) => add(other(F1, 'F1')) });
  const r = await run(guest(), c);
  assert.equal(r.status, 409);
  assert.ok(!r.json.availableTableIds.includes('F1'));
  assert.equal(c.calls.cancel.length, 1);
  assert.equal(c.rows.filter((x) => x.status === 'CONFIRMED' && x.tables[0].id === F1).length, 1, 'exactly one party holds the table');
});

test('2c. race: rival books just after us -> we were first, we keep the table', async () => {
  const c = fake({ afterCreate: ({ add }) => add(other(F1, 'F1')) });
  const r = await run(guest(), c);
  assert.equal(r.status, 200);
  assert.deepEqual(c.calls.cancel, []);
});

test('two Tablelist ID sets: conflicts match by table name, and bookings use the set that night uses', async () => {
  const F1_B = '4bd473f6eb88a272';
  const DJ3_B = '3b04c614662955f7';
  // Same table, the other ID set: still a conflict.
  const c = fake();
  c.add(other(F1_B, 'F1'));
  assert.equal((await run(guest(), c)).status, 409);

  // A set-1 night (learned from another table's reservation) books with set-1 IDs.
  const b = fake();
  b.add(other(DJ3_B, 'DJ3'));
  assert.equal((await run(guest(), b)).status, 200);
  assert.deepEqual(b.rows.at(-1).tables, [{ id: F1_B, name: 'F1' }]);

  // A table reserved earlier that night and since cancelled is the best evidence.
  const d = fake();
  d.add(other(F1_B, 'F1', { status: 'CANCELLED' }));
  await run(guest(), d);
  assert.equal(d.rows.at(-1).tables[0].id, F1_B);
});

test('a closed or cancelled reservation does not block the table (turned tables)', async () => {
  const c = fake();
  c.add(other(F1, 'F1', { status: 'CLOSED' }));
  c.add(other(F1, 'F1', { status: 'CANCELLED' }));
  assert.equal((await run(guest(), c)).status, 200);
});

test('3. duplicate submit: same guest, same table -> one reservation, same result', async () => {
  const c = fake();
  const first = await run(guest(), c);
  const second = await run(guest({ phone: '512-555-0142' }), c);
  assert.equal(second.status, 200);
  assert.equal(second.json.reservation.reference, first.json.reservation.reference);
  assert.equal(c.calls.create, 1);
});

test('3b. rapid double tap through the API route makes one attempt', async () => {
  resetMock();
  process.env.TABLELIST_MODE = 'mock';
  const body = guest({ date: SOON, tableId: 'F3', requestId: 'tap-1' });
  const [a, b] = await Promise.all([handle({ method: 'POST', body }), handle({ method: 'POST', body })]);
  assert.equal(a.status, 200);
  assert.equal(a, b);
});

test('4. validation: missing and invalid fields come back per field, nothing is sent', async () => {
  const c = fake();
  const r = await run(guest({ firstName: ' ', lastName: '', phone: '555', partySize: 0, plannedBottles: -2 }), c);
  assert.equal(r.status, 422);
  assert.deepEqual(Object.keys(r.json.fields).sort(), ['firstName', 'lastName', 'partySize', 'phone', 'plannedBottles']);
  assert.equal(c.calls.list, 0);

  assert.match((await run(guest({ partySize: 30 }), c)).json.fields.partySize, /seats up to 10/);
  assert.match((await run(guest({ phone: '' }), c)).json.fields.phone, /enter your phone/);
  assert.equal((await run(guest({ tableId: 'NOPE' }), c)).status, 422);
  for (const date of ['nope', undefined, '2026-10-07', '2026-09-25', '2027-06-04']) {
    // not a date, missing, a Wednesday, already past, too far ahead
    assert.equal((await run(guest({ date }), c)).status, 404, String(date));
  }
  assert.equal(c.calls.create, 0);
});

test('phone normalisation', () => {
  assert.equal(normalizePhone('(512) 555-0142'), '+15125550142');
  assert.equal(normalizePhone('1 512 555 0142'), '+15125550142');
  assert.equal(normalizePhone('+44 20 7946 0958'), '+442079460958');
  assert.equal(normalizePhone('555-0142'), null);
  assert.equal(normalizePhone('012 555 0142'), null);
});

test('5. Tablelist down: friendly error, nothing leaked, retry works', async () => {
  let down = true;
  const c = fake({ beforeCreate: () => { if (down) throw new TablelistError('server', 503, 'secret upstream detail'); } });
  const r = await run(guest(), c);
  assert.equal(r.status, 502);
  assert.equal(r.json.code, 'UPSTREAM');
  assert.ok(!JSON.stringify(r.json).includes('secret upstream detail'));
  down = false;
  assert.equal((await run(guest(), c)).status, 200);
});

test('5b. invalid credentials and timeouts on the first read are friendly too', async () => {
  for (const err of [new TablelistError('auth', 401, 'Unauthenticated'), new TablelistError('timeout', 0, 'timed out')]) {
    const r = await run(guest(), fake({ list: () => { throw err; } }));
    assert.equal(r.status, 502);
    assert.match(r.json.message, /Nothing was booked/);
  }
});

test('5c. create timed out but actually landed: guest gets success, not a second booking', async () => {
  const c = fake({ afterCreate: () => { throw new TablelistError('timeout', 0, 'timed out'); } });
  const r = await run(guest(), c);
  assert.equal(r.status, 200);
  assert.equal(c.rows.length, 1);
});

test('wrong night stored by Tablelist: cancelled and reported as an error, never a false success', async () => {
  const c = fake({ storeDate: '2026-10-08' });
  const r = await run(guest(), c);
  assert.equal(r.status, 502);
  assert.equal(c.calls.cancel.length, 1);
});

test('notes can be kept out of the Tablelist name', async () => {
  const c = fake();
  await reserve(guest(), { client: c, now: NOW, log: quiet, notesInName: false });
  assert.equal(c.rows[0].name, 'Georgia Smith');
});

test('the public catalog exposes every table and no availability or Tablelist IDs', async () => {
  const r = await handleEvent({ query: { date: EVENT }, now: NOW });
  const text = JSON.stringify(r.json);
  assert.equal(r.json.plan.tables.length, 14);
  assert.ok(!text.includes(F1));
  const keys = new Set(r.json.plan.tables.flatMap((t) => Object.keys(t)));
  for (const k of keys) assert.ok(!/tablelist|avail|booked|status|active/i.test(k), `${k} must not be public`);
});

test('mock mode scenarios: seeded conflict, flaky table, honeypot', async () => {
  resetMock();
  process.env.TABLELIST_MODE = 'mock';
  const taken = await handle({ method: 'POST', body: guest({ date: SOON, tableId: 'F2' }) });
  assert.equal(taken.status, 409);
  assert.ok(!taken.json.availableTableIds.includes('DJ5'));

  const flaky = guest({ date: SOON, tableId: 'DJ6', partySize: 8 });
  assert.equal((await handle({ method: 'POST', body: flaky })).status, 502);
  assert.equal((await handle({ method: 'POST', body: flaky })).status, 200);

  const bot = await handle({ method: 'POST', body: guest({ date: SOON, tableId: 'F4', website: 'http://spam' }) });
  assert.equal(bot.json.reservation, null);
  assert.equal((await handle({ method: 'GET' })).status, 405);
});

test('date picker: offers Thu/Fri/Sat nights from today; a bad date in the link falls back', async () => {
  const dates = bookableDates(NOW);
  assert.deepEqual(dates.slice(0, 5), ['2026-10-01', '2026-10-02', '2026-10-03', '2026-10-08', '2026-10-09']);
  assert.ok(dates.every((d) => [4, 5, 6].includes(new Date(`${d}T12:00:00Z`).getUTCDay())));

  const page = await handleEvent({ query: { date: '2026-10-17' }, now: NOW });
  assert.equal(page.json.event.dateLabel, 'Saturday, October 17');
  assert.deepEqual(page.json.dates[0], { date: '2026-10-01', weekday: 'Thu', day: 'Oct 1', title: '' });
  // A stale or bad date in the link lands on the next open night instead of an error.
  assert.equal((await handleEvent({ query: { date: '2026-09-01' }, now: NOW })).json.event.date, '2026-10-01');

});

test('the date the guest picked is what Tablelist receives and what the confirmation shows', async () => {
  let sent;
  const c = fake({ beforeCreate: ({ body }) => { sent = body.date; } });
  const r = await run(guest({ date: '2026-10-17' }), c);
  assert.equal(sent, '2026-10-17');
  assert.equal(r.status, 200);
  assert.equal(r.json.reservation.dateLabel, 'Saturday, October 17');
});

test('S1 and S2 are bookable 2-bottle tables for up to 10, booked with their one Tablelist ID', async () => {
  const c = fake();
  const r = await run(guest({ tableId: 'S1', partySize: 10 }), c);
  assert.equal(r.status, 200);
  assert.equal(r.json.reservation.bottleMinimum, 2);
  assert.deepEqual(c.rows[0].tables, [{ id: 'ccafe926ea45ac14', name: 'S1' }]);
  assert.equal((await run(guest({ tableId: 'DJ2', lastName: 'Jones', phone: '5125550199' }), c)).json.reservation.bottleMinimum, 3);
});

test('multi-table: one Tablelist reservation holding every chosen table, minimums and capacity add up', async () => {
  const c = fake();
  const r = await run(guest({ tableId: undefined, tableIds: ['F1', 'DJ2'], partySize: 18 }), c);
  assert.equal(r.status, 200);
  assert.equal(c.calls.create, 1);
  assert.deepEqual(c.rows[0].tables.map((t) => t.name), ['F1', 'DJ2']);
  assert.equal(r.json.reservation.tableName, 'Table F1 + DJ Table 2');
  assert.equal(r.json.reservation.bottleMinimum, 5);
  assert.match((await run(guest({ tableIds: ['F3', 'F4'], lastName: 'Jones', phone: '5125550199', partySize: 21 }), c)).json.fields.partySize, /Your tables seat up to 20/);

  // Same guest sending the same pair again gets the same reservation back.
  const again = await run(guest({ tableIds: ['DJ2', 'F1'], partySize: 18 }), c);
  assert.equal(again.json.reservation.reference, r.json.reservation.reference);
  assert.equal(c.calls.create, 1);
});

test('multi-table conflict: one taken table blocks the whole booking and is named; the rest stay available', async () => {
  const c = fake();
  c.add(other('fbd811b5cadc32e5', 'DJ2'));
  const r = await run(guest({ tableIds: ['F1', 'DJ2'] }), c);
  assert.equal(r.status, 409);
  assert.equal(c.calls.create, 0, 'nothing is booked, not even the free table');
  assert.deepEqual(r.json.unavailableTableIds, ['DJ2']);
  assert.ok(r.json.availableTableIds.includes('F1'));

  // Race on just one of two tables: the whole reservation is withdrawn.
  const d = fake({ beforeCreate: ({ add }) => add(other('fbd811b5cadc32e5', 'DJ2')) });
  const raced = await run(guest({ tableIds: ['F1', 'DJ2'] }), d);
  assert.equal(raced.status, 409);
  assert.equal(d.calls.cancel.length, 1);
  assert.deepEqual(raced.json.unavailableTableIds, ['DJ2']);
  assert.equal((await run(guest({ tableIds: [] }), c)).status, 422);
  assert.equal((await run(guest({ tableIds: ['F1', 'NOPE'] }), c)).status, 422);
});
