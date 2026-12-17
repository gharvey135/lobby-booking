# Tablelist integration notes

> Note (2026-12-16): this records what was known on 2026-10-01, before launch.
> The app has since gone live and creates reservations in the real account
> (`TABLELIST_MODE` is `live` in `wrangler.jsonc`).

Researched 2026-10-01 against the official docs and, read-only, against The
Lobby's real Tablelist account. Each claim below is marked:

- **[verified]** seen in a real response from the live account
- **[docs]** stated in Tablelist's documentation, not exercised
- **[unverified]** an assumption; the code is written to fail safely if wrong

No write of any kind has been made to the live account.

## Authentication

**[verified]** Header `x-tl-api-key: <organization API key>` on every request.
Keys are created in TablelistPro under Organization → API Keys.

- `GET /ping` with the key → `200 {"message": "Hello organization 'The Lobby at 6W' ..."}`
- Bad key → `401 {"name":"Unauthenticated Error","message":"Unauthenticated","errors":[...]}`
- Valid key, wrong venue → `403 {"name":"Forbidden Error", ...}`

The key is read from the `TABLELIST_API_KEY` environment variable by
`lib/tablelist.js` and nowhere else.

## Base URL

**[verified]** `https://api.tablelist.com/2025-03`

The docs also list `https://api-dev.tablelist.com/2025-03`. **[verified]** The
Lobby's key is rejected there (401), so there is no sandbox available to us.

## Relevant endpoints

| Used for | Call | Status |
|---|---|---|
| Who has which table on a night | `GET /venues/{venueId}/admission-groups?type=TABLE&dateStart=D&dateEnd=D&limit=100&skip=N` | verified |
| Create the reservation | `POST /venues/{venueId}/admission-groups` | docs only |
| Undo a reservation that lost a race | `PUT /venues/{venueId}/admission-groups/{id}` with `{"status":"CANCELLED"}` | docs only |

Venue ID: **[verified]** `397b6b81c74e83d2` ("The Lobby at 6W", America/Chicago),
from `GET /venues`. Note it is a 16-character hex string even though the docs
call it a "UUID".

List behaviour, **[verified]**:
- Results come back as `{ "data": [...] }`.
- `dateStart`/`dateEnd` are needed in practice; `YYYY-MM-DD` works, and using
  the same day for both returns exactly that night.
- A request for 250 rows returned 200, so the code pages 100 at a time.
- Query numbers are type-checked: a bad value returns
  `400 {"name":"Controller Validation Error","errors":[{"type":"Data Validation Error","message":"..."}],"message":"Bad request"}`.
- Rate limit **[docs]**: 20 requests/second per key, `429` with `Retry-After`.

## Table data

**There is no endpoint that lists a venue's tables.** `/venues/{id}/tables` and
`/venues/{id}/layout` return 404 **[verified]**. `GET /venues/{id}/inventory`
returns an empty list for this venue **[verified]** (inventory is Tablelist's
sellable products, and The Lobby has none configured), and
`GET /venues/{id}/events` is also empty.

So the app does not fetch tables from Tablelist. The table catalog, minimums,
capacities and map positions live in `config/venue.js`.

## Table identifiers

**[verified]** A table appears inside a reservation as `{ "id": "<16 hex>", "name": "<short name>" }`.

**[verified] The same table has two different IDs, and which one is used
depends on the night.** Read from 265 real reservations (Aug 1 – Oct 31 2026):

| Name | Set 0 ID | Set 1 ID |
|---|---|---|
| F1 | 6fd1087e43f1329e | 4bd473f6eb88a272 |
| F2 | 71b3f896e7064f18 | 8547510646ac6a44 |
| F3 | c839efb773c93eae | acf8f13ccb33737a |
| F4 | 3e8c9113eb888f78 | db75692240c60eb1 |
| F5 | 59f614f951c134d8 | 8c7c1ffb5350449f |
| F6 | e72c188ba554efa4 | 99722036a817ba27 |
| DJ1 | 9693d30168edc6b6 | a305c3d9fa7febc6 |
| DJ2 | fbd811b5cadc32e5 | 691a833eac6e92ac |
| DJ3 | 7b163d6728b074ba | 3b04c614662955f7 |
| DJ4 | e1a897d02fe65655 | 3730d820b3f407b2 |
| DJ5 | 2eb19335f9cc58c4 | 85c3c44702e3ff35 |
| DJ6 | df88759c14a692f1 | 5dc07053475d7832 |
| DJ | d9b620ac44f3f45b | – |
| P1 | a4a4db54a7d6b98f | – |
| P2 | b4b4193ded8637b4 | – |
| S1 | – | ccafe926ea45ac14 |
| S2 | – | 2a8045ef74e38dc3 |

Which set each night used:

| Nights | Set |
|---|---|
| Aug 1 – Sep 12 | 0 |
| Sep 17, Sep 25 | mostly 1, one set-0 reservation each |
| Sep 18, 19, 26, Oct 1, 2, 3 | 1 |
| Oct 9, Oct 10 | 0 |

It tracks the night, not when the reservation was typed in: the Oct 9
reservation was created Sep 28 and has set-0 IDs, while one created Sep 27 for
Oct 3 has set-1 IDs. The likely cause is two floor layouts in Tablelist
assigned to different dates, but **why is [unverified]**; the API exposes no
layout information. Worth asking Tablelist support or checking the floor-plan
settings in TablelistPro.

How the app copes (`resolveTablelistId` in `lib/reserve.js`):

- **Checking who has a table** matches on the table *name* or either ID, so it
  is right whichever set a night uses.
- **Booking** picks the ID from evidence on that night, in order: the ID this
  same table was reserved with that night; else the set any other table used
  that night; else set 0, with a server log line saying it had nothing to go
  on. An event can pin a set with `idSet` in `config/venue.js`.

**[unverified]** What Tablelist does if a reservation is created with the
other set's ID on a given night (rejects it, or stores it but shows it off the
floor plan). This can only matter on a night with no reservations yet.

F1–F6, DJ1–DJ6, S1 and S2 are on the map. S1 and S2 have only one known ID
each (set 1), so that ID is used on every night; whether Tablelist accepts it
on a set-0 night is **[unverified]**. DJ (the booth), P1 and P2 are not
bookable.

A table that has never been reserved cannot be discovered through the API. If a
table is added in Tablelist, reserve it once by hand, then read its ID with the
list call above.

## Reservation creation

**[docs]** `POST /venues/{venueId}/admission-groups`. Documented body:

| Field | Type | Required | We send |
|---|---|---|---|
| date | string | yes | the night the guest picked, `YYYY-MM-DD` |
| type | TABLE / GUEST_LIST / TALLY / TICKET | yes | `TABLE` |
| firstName | string or null | yes | yes |
| lastName | string or null | yes | yes |
| name | string or null | no | "First Last", plus planned bottles/notes (see below) |
| phone | string or null | no | E.164, e.g. `+15125551234` |
| guestsExpected | number or null | no | party size (sent, but ignored by Tablelist: see below) |
| tables | array of `{ id, name }`, both required | no | every table the guest selected (one reservation, several tables) |
| email | string or null | no | not sent |
| administrativeArea | string or null | no | not sent |
| assignedTo | string or null | no | not sent |

The nested `tables` schema is `[{ "id": string, "name": string }]`, matching
what real reservations contain.

Response **[docs]**: the admission group object (`id`, `date`, `created`,
`status`, `tables`, guest fields...). Single-object endpoints return the object
at the top level with no `data` wrapper (seen on `GET /venues/{id}`).

**[verified 2026-10-01]** A real booking made through the site on Oct 9 / F2
was stored on the right night (`2026-10-09T06:00:00.000Z`), on the right table,
as `CONFIRMED`, with first name, last name, name and phone. So `YYYY-MM-DD`
is accepted and the initial status is `CONFIRMED`.

**[verified] `guestsExpected` is not stored for TABLE reservations.** It was
sent as a number on create and came back `0`. `PUT` with `guestsExpected: 10`
returns 200 and still reads back `0`; so do `guestsExpectedUnisex` and
`guestCounts` (names from the webhook docs). A string value is rejected with
400, so the field is validated and then dropped. Staff-entered reservations do
have guest counts, so this is an API gap to raise with Tablelist support. Until
then the party size is written into the reservation name.

The two original open questions, kept for the record:

1. **Date format.** The docs say only "string". Stored dates look like
   `2026-10-09T06:00:00.000Z`. We send `YYYY-MM-DD`, the format the list filter
   accepts. Guard: after creating, the code compares the stored date with the
   one requested; on a mismatch it cancels the reservation and shows the guest
   an error instead of a confirmation.
2. **Initial status.** All 265 existing reservations were created by staff and
   upcoming ones are `CONFIRMED`. We assume an API-created one is too. If it
   came back `PENDING` it would still hold the table in our logic.

## Availability

**Tablelist has no availability endpoint, and it does not appear to refuse a
double booking.** **[verified]** In the venue's own data, nine table/night
pairs have two or more non-cancelled reservations (for example DJ4 on Sep 12
has two `CLOSED` reservations created three hours apart: a turned table). The
create schema documents no conflict error. Whether the API would reject a
second `CONFIRMED` reservation on the same table is **[unverified]**, so the
app does not depend on it.

Instead, `lib/reserve.js` decides availability from the reservation list:

- A table is **taken** if any `TABLE` reservation that night includes its ID
  with a status other than `CANCELLED`, `DENIED` or `CLOSED`.
- **Before** creating: if taken by someone else, return "table unavailable" and
  the list of tables that are free. Nothing is created.
- **After** creating: read the list again. If another party's reservation on
  the same table has an earlier `created` time, ours is cancelled and the guest
  gets the same "table unavailable" flow. Earliest wins, so two simultaneous
  guests reach opposite, consistent answers.
- If Tablelist does reject the create with a 4xx and the table is taken, that
  is treated as the same conflict.

Remaining gap, stated plainly: if the cancel call in the "after" step fails,
two reservations stay on one table. The guest is still told to pick another
table and the server logs `DOUBLE BOOKING ... NEEDS STAFF ATTENTION`.

Availability is only ever sent to the browser inside a conflict response.

## Idempotency

**[docs]** Tablelist documents no idempotency key. The app uses three layers:

1. The Confirm button disables itself and shows a loading state.
2. The browser sends a `requestId`; repeats that reach the same server instance
   share one attempt.
3. Before creating, the server looks for an active reservation with the same
   table, night, phone number and last name. If found, that reservation is
   returned as the success. This also covers a refresh, a network retry, and a
   create that timed out but actually went through.

POST requests are never automatically retried.

## Webhooks

Not needed for this MVP. **[docs]** Tablelist can POST
`ADMISSION_GROUP_CREATED` / `ADMISSION_GROUP_UPDATED` events to a URL set under
Organization → Webhooks. They would only matter if we kept our own copy of
reservations, which we deliberately do not.

## Guest data

Written to Tablelist on a successful booking: first name, last name, display
name, phone, party size, the table, the date. Staff see the reservation in
Tablelist exactly as if they had typed it.

Existing staff-entered reservations mostly have blank phone and email, so there
is no house phone format to match; E.164 is used.

## Unsupported fields

| Product wants | Tablelist | What the app does |
|---|---|---|
| Party size | field exists but the API does not store it | appended to `name` |
| Guest's reference code | no field | generated by us, appended to `name` |
| Notes / special requests | no field | appended to `name` |
| Planned bottle count | no field | appended to `name` |
| Bottle minimum | not stored (`inventoryPrice` is 0 on every reservation) | lives in `config/venue.js` |
| Table capacity, map position | not available | lives in `config/venue.js` |
| Email | optional | not collected |

With notes on, a reservation name looks like
`Georgia Smith (party of 10; plans 4 btl; ref K7M2QD; Birthday celebration)`. This uses a documented
field rather than inventing one, and puts the information where staff already
look. Notes are cut to 60 characters. Set `TABLELIST_NOTES_IN_NAME=0` to send
the plain name and drop both. No database was added for these two fields.

## Tablelist widget

Not used. The developer page describes the widgets only as "drop-in
components with minimal configuration" for Tablelist's own booking experience.
Nothing in the docs offers a custom floor map, hiding availability on first
load, or a replacement-table flow, which are this product's core requirements.
I could not test a widget against this account, so this is a judgement from
the documentation, not a verified limitation.

## Marketing page vs. API reference

https://www.tablelistpro.com/developers advertises "availability" access and
webhook events such as `reservation.cancelled` and `table.status_changed`. The
API reference documents no availability endpoint and only three webhook events
(`ADMISSION_GROUP_CREATED`, `ADMISSION_GROUP_UPDATED`,
`RESERVATION_REQUEST_CREATED`). The code relies only on what the reference
documents and the live account confirmed.

## Real-account validation

Done, read-only:
- key works; organization and venue identified
- venue ID, timezone
- reservation object shape and status values in use
  (`CONFIRMED`, `CHECKED_IN_FULL`, `CLOSED`, `CANCELLED`)
- every table ID and name above, and that two ID sets exist
- single-night list filter
- error bodies for 400, 401, 403, 404
- inventory and events are empty; no tables endpoint; no sandbox access

Not done, because each needs a write to the live account:
- an actual create (date format, initial status, phone format accepted)
- whether a create on a taken table is rejected
- what happens when a table ID from the other set is used
- cancel via `PUT ... {"status":"CANCELLED"}`

**[verified 2026-10-01] Conflict path on the live account.** With F5+DJ4 and
F2 reserved on Oct 9, booking DJ4 through the site returned "table
unavailable" with F5, F2 and DJ4 marked taken, and booking F1+F2 named F2 and
kept F1. No reservation was created in either case.

Still not exercised live: a multi-table create, the cancel call, and the
race path. Staff-entered reservations with two tables exist in the account, so
the shape is known to be valid.

Suggested one-time check before sending the link to guests: book one table
through the site for a far-future test date, confirm it appears correctly in
Tablelist, then cancel it there.

## Decisions

- **No database.** Tablelist is the only record of reservations. Tables are
  static config.
- **Static page + two serverless routes on Cloudflare Workers**, no
  framework. Cloudflare was chosen over Vercel because Vercel's free plan is
  non-commercial only and the venue's other tools already run on Cloudflare.
  Deployed 2026-10-01 in live mode; on the deployed site a booking of DJ4 on
  Oct 9 (already reserved) returned "table unavailable" and created nothing. `GET /api/event` serves the bookable nights and the catalog; `POST /api/reservations`
  does the booking.
- **Check, create, re-check** instead of trusting Tablelist to reject, for the
  reasons under Availability.
- **Tablelist IDs stay on the server.** The browser only knows `F1`, `DJ3`.
- **Mock is the default.** Live requires `TABLELIST_MODE=live` explicitly.

## Official sources

- https://www.tablelistpro.com/developers
- https://api-docs.tablelistpro.com/docs/getting-started
- https://api-docs.tablelistpro.com/docs/rate-limits
- https://api-docs.tablelistpro.com/docs/webhooks
- https://api-docs.tablelistpro.com/reference/ping-1
- https://api-docs.tablelistpro.com/reference/listvenues
- https://api-docs.tablelistpro.com/reference/listvenueinventory
- https://api-docs.tablelistpro.com/reference/listadmissiongroups
- https://api-docs.tablelistpro.com/reference/createadmissiongroup
- https://api-docs.tablelistpro.com/reference/getadmissiongroupbyid
- https://api-docs.tablelistpro.com/reference/updateadmissiongroupbyid
- https://api-docs.tablelistpro.com/llms.txt (index; append `.md` to any page for its OpenAPI)
