// Fake Tablelist for TABLELIST_MODE=mock. Same interface as lib/tablelist.js,
// same record shape as the real API. Never loaded in live mode.
//
// Built-in scenarios (see README "Mock mode"):
//   F2 and DJ5  are already reserved      -> "table unavailable" + replacement flow
//   DJ6         fails the first attempt   -> API error, then Try Again succeeds
//   any other   books normally; booking it again as someone else conflicts

import { TablelistError } from './tablelist.js';

const store = (globalThis.__lobbyMock ??= { byDate: new Map(), failedOnce: new Set(), seq: 0 });
const SEEDED = [
  { id: '71b3f896e7064f18', name: 'F2' },
  { id: '2eb19335f9cc58c4', name: 'DJ5' },
];
const FLAKY_TABLE = 'DJ6';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const newId = () => (++store.seq).toString(16).padStart(4, '0') + Math.random().toString(16).slice(2, 14);

function night(date) {
  if (!store.byDate.has(date)) {
    store.byDate.set(
      date,
      SEEDED.map((t) => ({
        id: newId(),
        type: 'TABLE',
        status: 'CONFIRMED',
        date: `${date}T06:00:00.000Z`,
        created: '2026-01-01T00:00:00.000Z',
        firstName: 'Existing',
        lastName: 'Guest',
        phone: '',
        guestsExpected: 6,
        tables: [t],
      }))
    );
  }
  return store.byDate.get(date);
}

export function createMockClient({ latencyMs = 700 } = {}) {
  return {
    async listTableReservations(date) {
      await sleep(latencyMs / 4);
      return night(date).map((r) => ({ ...r }));
    },

    async createTableReservation(body) {
      await sleep(latencyMs);
      const tableName = body.tables?.[0]?.name;
      if (tableName === FLAKY_TABLE && !store.failedOnce.has(body.date)) {
        store.failedOnce.add(body.date);
        throw new TablelistError('server', 503, 'mock outage');
      }
      const record = {
        id: newId(),
        type: 'TABLE',
        status: 'CONFIRMED',
        date: `${body.date}T06:00:00.000Z`,
        created: new Date().toISOString(),
        name: body.name,
        firstName: body.firstName,
        lastName: body.lastName,
        phone: body.phone,
        guestsExpected: body.guestsExpected,
        tables: body.tables,
      };
      night(body.date).push(record);
      return { ...record };
    },

    async cancelReservation(id) {
      for (const list of store.byDate.values()) {
        const r = list.find((x) => x.id === id);
        if (r) r.status = 'CANCELLED';
      }
      return {};
    },
  };
}

export function resetMock() {
  store.byDate.clear();
  store.failedOnce.clear();
}
