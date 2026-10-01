// The reservation decision. Tablelist is the only source of truth; this file
// holds no state of its own.
//
// Why it checks before AND after creating: Tablelist's API does not refuse a
// second reservation on a table that is already taken (the venue's own history
// has several on one table in one night). So "is it free?" is our job:
//
//   1. read the night's reservations     -> already ours? return it (idempotent)
//                                        -> someone else's? conflict
//   2. create
//   3. read again                        -> if another party got there first in
//                                           the gap, cancel ours and conflict

import { getEvent, dateLabel } from './catalog.js';
import { validateGuest } from './validate.js';

// A table is free again once its reservation is closed out or cancelled.
const INACTIVE = new Set(['CANCELLED', 'DENIED', 'CLOSED']);
const isActive = (r) => r.type === 'TABLE' && !INACTIVE.has(r.status);
// Matched by name as well as ID: the account has two ID sets for the same
// tables (see config/venue.js), and the name is what stays constant.
const onTable = (r, table) => (r.tables || []).some((t) => t.name === table.tablelistName || (t.id && table.tablelistIds.includes(t.id)));

// Which of the table's Tablelist IDs to book with on this night.
export function resolveTablelistId(event, table, reservations, log = console) {
  // A table that exists in only one set (S1, S2) always books with that ID.
  const only = table.tablelistIds.filter(Boolean);
  if (only.length === 1) return only[0];
  if (Number.isInteger(event.idSet) && table.tablelistIds[event.idSet]) return table.tablelistIds[event.idSet];
  const seen = reservations.flatMap((r) => r.tables || []);
  // Best evidence: this very table was reserved that night (any status).
  const same = seen.findLast((t) => t.id && t.name === table.tablelistName && table.tablelistIds.includes(t.id));
  if (same) return same.id;
  // Next best: another table that night tells us which set is in use.
  for (const t of seen.toReversed()) {
    const set = t.id ? event.tables.find((x) => x.tablelistIds.includes(t.id))?.tablelistIds.indexOf(t.id) : -1;
    if (set >= 0 && table.tablelistIds[set]) return table.tablelistIds[set];
  }
  log.error(`[reserve] no reservations yet on ${event.date} to learn the table ID set from; using set 0 for ${table.localId}`);
  return table.tablelistIds[0];
}
const last10 = (p) => String(p || '').replace(/\D/g, '').slice(-10);
const sameGuest = (r, guest) =>
  last10(r.phone).length === 10 &&
  last10(r.phone) === last10(guest.phone) &&
  String(r.lastName || '').trim().toLowerCase() === guest.lastName.toLowerCase();

const MSG = {
  unavailable: 'That table was just reserved. Please choose another table.',
  upstream: 'We could not reach our reservation system. Nothing was booked. Please try again.',
  unknownEvent: 'That date is not open for online booking. Please choose another date.',
  unknownTable: 'Please choose a table.',
};

// One Tablelist reservation can hold several tables (the venue's own history
// has them), so a multi-table booking is a single reservation.
export function buildTablelistBody(event, tables, guest, { notesInName = true, tablelistIds, reference = '' } = {}) {
  // Tablelist has no notes field, and its API ignores guestsExpected on TABLE
  // reservations (verified live), so staff read these from the name instead.
  const extras = [];
  if (notesInName) {
    extras.push(`party of ${guest.partySize}`);
    if (guest.plannedBottles) extras.push(`plans ${guest.plannedBottles} btl`);
    if (reference) extras.push(`ref ${reference}`);
    if (guest.notes) extras.push(guest.notes.slice(0, 60));
  }
  const fullName = `${guest.firstName} ${guest.lastName}`;
  return {
    date: event.date,
    name: extras.length ? `${fullName} (${extras.join('; ')})` : fullName,
    firstName: guest.firstName,
    lastName: guest.lastName,
    phone: guest.phone,
    guestsExpected: guest.partySize,
    tables: tables.map((t, i) => ({ id: tablelistIds?.[i] || t.tablelistIds.find(Boolean), name: t.tablelistName })),
  };
}

// The guest's reference is written into the Tablelist name at creation, so the
// same code is on their screen and in front of staff.
const REF_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // no 0/O, 1/I/L
const newReference = () => Array.from({ length: 6 }, () => REF_CHARS[Math.floor(Math.random() * REF_CHARS.length)]).join('');
const referenceOf = (r) => String(r.name || '').match(/\bref ([A-Z0-9]{6})\b/)?.[1] || String(r.id || '').slice(-6).toUpperCase();

const sum = (tables, field) => tables.reduce((n, t) => n + t[field], 0);

function success(event, tables, guest, reservation) {
  return {
    status: 200,
    json: {
      ok: true,
      reservation: {
        reference: referenceOf(reservation),
        tableIds: tables.map((t) => t.localId),
        tableName: tables.map((t) => t.displayName).join(' + '),
        // Each table's minimum applies, so several tables add up.
        bottleMinimum: sum(tables, 'bottleMinimum'),
        partySize: guest.partySize,
        plannedBottles: guest.plannedBottles,
        firstName: guest.firstName,
        dateLabel: dateLabel(event.date),
        doors: event.doors,
      },
    },
  };
}

function conflict(event, reservations, tables) {
  const active = reservations.filter(isActive);
  const taken = (t) => active.some((r) => onTable(r, t));
  const lost = tables.filter(taken);
  return {
    status: 409,
    json: {
      ok: false,
      code: 'TABLE_UNAVAILABLE',
      message: MSG.unavailable,
      unavailableTableIds: lost.map((t) => t.localId),
      availableTableIds: event.tables.filter((t) => !taken(t)).map((t) => t.localId),
    },
  };
}

const upstream = () => ({ status: 502, json: { ok: false, code: 'UPSTREAM', message: MSG.upstream } });

export async function reserve(input, { client, log = console, now = new Date(), notesInName = true }) {
  const event = getEvent(input.date, now);
  if (!event) {
    return { status: 404, json: { ok: false, code: 'EVENT', message: MSG.unknownEvent } };
  }
  const wanted = [...new Set(Array.isArray(input.tableIds) ? input.tableIds : [input.tableId])];
  const tables = wanted.map((id) => event.tables.find((t) => t.localId === id));
  if (!tables.length || tables.some((t) => !t)) {
    return { status: 422, json: { ok: false, code: 'VALIDATION', message: MSG.unknownTable, fields: { tableId: MSG.unknownTable } } };
  }
  const v = validateGuest(input, { maximumCapacity: sum(tables, 'maximumCapacity'), count: tables.length });
  if (!v.ok) {
    return { status: 422, json: { ok: false, code: 'VALIDATION', message: 'Please check the highlighted fields.', fields: v.fields } };
  }
  const guest = v.guest;
  const where = `${event.id}/${tables.map((t) => t.localId).join('+')}`;
  const onOurs = (r) => tables.some((t) => onTable(r, t));

  const fail = (stage, err) => {
    log.error(`[reserve] ${stage} failed for ${where}: ${err?.kind || err?.name} ${err?.status || ''} ${err?.detail || err?.message || ''}`);
    return upstream();
  };

  // 1. Who has these tables tonight?
  let before;
  try {
    before = await client.listTableReservations(event.date);
  } catch (err) {
    return fail('pre-check', err);
  }
  const mineAlready = before.find((r) => isActive(r) && sameGuest(r, guest) && tables.every((t) => onTable(r, t)));
  if (mineAlready) return success(event, tables, guest, mineAlready); // double tap, retry or refresh
  if (before.some((r) => isActive(r) && onOurs(r))) return conflict(event, before, tables);

  // 2. Create.
  let created;
  let createError;
  try {
    const tablelistIds = tables.map((t) => resolveTablelistId(event, t, before, log));
    created = await client.createTableReservation(buildTablelistBody(event, tables, guest, { notesInName, tablelistIds, reference: newReference() }));
  } catch (err) {
    createError = err;
  }

  // 3. Read back. Also settles a create that timed out but may have landed.
  let after;
  try {
    after = await client.listTableReservations(event.date);
  } catch (err) {
    if (createError) return fail('create', createError);
    log.error(`[reserve] post-check failed for ${where}; Tablelist accepted ${created?.id}. Trusting the create.`);
    return success(event, tables, guest, created);
  }

  const active = after.filter((r) => isActive(r) && onOurs(r));
  const mine = created?.id ? active.find((r) => r.id === created.id) || created : active.find((r) => sameGuest(r, guest));

  if (!mine) {
    // In case Tablelist does refuse a taken table: a 4xx plus someone else on it.
    if (createError?.kind === 'rejected' && active.length) return conflict(event, after, tables);
    return fail('create', createError || new Error('created reservation not found'));
  }

  // Tablelist stored it on a different night than we asked for: undo, don't confirm.
  if (mine.date && String(mine.date).slice(0, 10) !== event.date) {
    log.error(`[reserve] DATE MISMATCH for ${where}: asked ${event.date}, Tablelist stored ${mine.date}. Cancelling ${mine.id}.`);
    await client.cancelReservation(mine.id).catch((e) => log.error(`[reserve] cancel failed for ${mine.id}: NEEDS STAFF ATTENTION ${e?.status || ''}`));
    return upstream();
  }

  // Someone else created theirs on any of our tables in the gap. Earliest wins;
  // ties break on id so both sides reach the same answer. The whole booking is
  // withdrawn, so a party is never left holding half of what it asked for.
  const beatUs = active.some(
    (r) => r.id !== mine.id && !sameGuest(r, guest) && (r.created < mine.created || (r.created === mine.created && r.id < mine.id))
  );
  if (beatUs) {
    try {
      await client.cancelReservation(mine.id);
    } catch (e) {
      log.error(`[reserve] DOUBLE BOOKING on ${where}: could not cancel ${mine.id}. NEEDS STAFF ATTENTION ${e?.status || ''}`);
    }
    return conflict(event, after.filter((r) => r.id !== mine.id), tables);
  }

  return success(event, tables, guest, mine);
}
