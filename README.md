# lobby-booking

Guest table booking and a waitlist for The Lobby Social Bar in Austin, a venue
I co-own. It runs in production on Cloudflare Workers and writes reservations
straight into TableList, the venue's reservation system.

## The problem

Bottle-service tables are sold through TableList. Before this, staff typed
each guest's reservation into TableList by hand, and on sold-out nights there
was nowhere to put the overflow.

Putting a booking page directly on TableList's API had four obstacles:

- **No sandbox.** The account's key is rejected by TableList's dev API, so the
  only place to test a write is the real account.
- **No double-booking guard.** The API accepts a second reservation on a table
  that is already taken. The venue's own history has several reservations on
  one table on one night.
- **Two ID sets.** Each table has two TableList IDs in this account, and which
  set a night uses varies.
- **No idempotency key, no notes field, and party size is not saved** on table
  reservations.

What was verified about the API, and what was not, is in
[`TABLELIST_INTEGRATION_NOTES.md`](TABLELIST_INTEGRATION_NOTES.md). How this
fits with the venue's other integrations is in the
[venue-integration write-up](https://github.com/gharvey135/venue-integration#running-in-production-at-the-lobby).

## What is live

| Page | What it does |
|---|---|
| [/book](https://lobby-booking.plain-wood-cd17.workers.dev/book) | A guest picks a night, picks one or more tables on a floor map, enters name, phone and party size, and confirms. The reservation is created in TableList. No app, login or payment. |
| [/waitlist](https://lobby-booking.plain-wood-cd17.workers.dev/waitlist) | For sold-out nights. A guest picks a night and leaves name, phone, party size and planned bottles. Stored in Cloudflare D1. |
| `/waitlist-staff` | The staff view of the waitlist: tonight first, then future nights. Needs a passcode. |

Production runs with `TABLELIST_MODE` set to `live` (see `wrangler.jsonc`), and
`/api/event` reports `testMode: false`.

**If you are trying it:** the waitlist is fine to try. Please do not confirm a
booking on the live site; it reserves a real table. Use the local mock below
instead.

## How a booking is decided

The logic is in `lib/reserve.js`. TableList is the only record; the app keeps
no booking state of its own.

1. **Check before.** Read the night's table reservations. If this guest
   already holds these tables (same phone and last name), return that
   reservation instead of creating another. If anyone else holds one of them,
   return a conflict with the tables that are still open.
2. **Create** one TableList reservation holding every chosen table, using the
   table ID set that night already uses.
3. **Check after.** Read the night again. If another reservation landed on one
   of these tables first (earliest `created` wins, ties broken by ID so both
   sides agree), cancel ours and return a conflict. If TableList stored it on a
   different night than asked, cancel it and return an error. Only then does the
   guest see a confirmation.

Other decisions, each covered by a test:

- **Fails safe to mock.** Anything other than `TABLELIST_MODE=live` uses a
  pretend TableList (`lib/client.js`), so a missing setting can never write to
  the real account. In mock mode the page shows a "Test mode" banner.
- **Duplicate submits make one reservation.** The same `requestId` on one
  server instance shares one attempt (`api/reservations.js`). Across instances,
  step 1 recognises the guest's existing reservation.
- **A create that timed out but landed** is found in step 3 and confirmed,
  rather than booked twice.
- **Only reads are retried.** A `429` on a GET is retried up to twice; POSTs are
  never retried, since a retried create could make a second reservation. Every
  call has an 8 second timeout (`lib/tablelist.js`).
- **Multi-table is all or nothing.** If one of several chosen tables is taken,
  nothing is booked and the taken table is named.
- **Tables are matched by name as well as ID**, so a reservation made under
  either ID set counts as taken.
- **Honeypot.** A hidden `website` field; submissions that fill it are dropped
  silently on both the booking and waitlist endpoints.
- **The page never shows availability up front.** `/api/event` sends the
  catalog only, with no TableList IDs. Availability is checked on Confirm.
- **Notes go in the name.** TableList has no notes field and drops party size,
  so party size, planned bottles, notes and the guest's reference code are
  appended to the reservation name, where staff see them (see below).
- **Waitlist** (`api/waitlist.js`, `lib/waitlist.js`): the same phone on the
  same night keeps its original place; staff removals are soft (rows are kept as
  `removed`); staff endpoints need the `WAITLIST_STAFF_KEY` passcode. A night
  runs until 3am Austin time (`lib/nights.js`). The full waitlist write-up is in
  [`docs/WAITLIST.md`](docs/WAITLIST.md).

## Run it locally

Needs Node.js 20 or newer. No TableList key and no Cloudflare account needed.

```
git clone https://github.com/gharvey135/lobby-booking
cd lobby-booking
npm ci
npm test            # 34 tests: booking rules and waitlist
npm run dev:mock    # http://localhost:3000/book against a pretend TableList
```

The mock has three built-in situations:

| Pick this table | What happens |
|---|---|
| **F2** or **DJ5** | Already reserved: the guest sees "That table was just reserved" and a map of what is still open. |
| **DJ6** | The first Confirm fails as if TableList were down. **Try again** works. |
| Any other | Books normally. Booking the same table again with a different phone number is refused. |

`http://localhost:3000/waitlist` and `/waitlist-staff` also work locally. The
waitlist is kept in memory and the staff passcode is `dev`. Mock bookings and
waitlist entries are forgotten when the server stops.

## Layout

| Path | What it is |
|---|---|
| `config/venue.js` | Tables, minimums, capacities, map positions, bookable nights, venue copy. |
| `public/` | The guest pages (booking, waitlist, staff waitlist, bottle menu). |
| `api/` | Request handlers: `event.js` (catalog), `reservations.js` (booking), `waitlist.js`. |
| `lib/reserve.js` | The booking decision described above. |
| `lib/tablelist.js` | The real TableList client. The only file that reads the API key. |
| `lib/mock.js` | The pretend TableList used by `dev:mock` and the tests. |
| `lib/waitlist.js`, `lib/nights.js` | Waitlist validation and storage (D1 in production, memory locally), and night boundaries. |
| `migrations/` | D1 schema for the waitlist. |
| `src/worker.js`, `wrangler.jsonc` | Cloudflare entry point and config. |
| `dev-server.mjs` | Local server used by `npm run dev` and `npm run dev:mock`. |
| `test/` | `node --test` suites. |
| `docs/OPERATIONS.md` | Runbook for the venue: deploying, changing tables and nights, the waitlist, pausing bookings. |
| `docs/WAITLIST.md` | How the waitlist works and why: night boundaries, keeping a guest's place, soft deletes, limits. |

## Known TableList limitations

- **TableList does not stop double bookings.** The app checks the night's
  reservations itself, before and after creating. A table counts as taken if
  it has a reservation that is not cancelled, denied or closed.
- **Tables have two sets of IDs.** The app works out the right set from that
  night's existing reservations. On a night with no reservations at all it uses
  the first set and says so in the server log. S1 and S2 have only one ID.
- **No notes or bottle-count field**, and party size is accepted but not saved.
  See below.
- **No way to list tables or minimums** from TableList, which is why they live
  in `config/venue.js`.
- **No idempotency key.** The same phone number and last name on the same table
  and night is treated as the same reservation, however many times Confirm is
  sent.
- If someone books a table directly in TableList during the second or two a
  guest's booking is in flight, the later of the two is cancelled
  automatically. If that cancel fails, the server log says
  `DOUBLE BOOKING ... NEEDS STAFF ATTENTION`.

### Notes and planned bottles

TableList has nowhere to store these, so they are added to the reservation
name, where staff will see them:

`Georgia Smith (party of 10; plans 4 btl; ref K7M2QD; Birthday celebration)`

The `ref` code is the same reference the guest sees on their confirmation
screen. Set `TABLELIST_NOTES_IN_NAME=0` to send the plain name instead; notes
and planned bottles are then not saved anywhere.

## Limits

- **No sandbox means live writes are only checked by hand.** The tests run
  against the mock, which copies the record shape of real API responses. The
  create and cancel calls are written to TableList's docs; the manual test
  booking in `docs/OPERATIONS.md` is how a change to them is checked.
- **The double-booking guard narrows the race, it cannot remove it.** TableList
  has no lock, so a booking made in TableList's own app during the
  create-and-recheck window is resolved by cancelling the later one.
- **The booking page is public.** Anyone with the link can book. The honeypot
  stops simple bots; there is no other rate limiting.
- **The in-flight dedupe is per server instance.** Repeats that land on
  different Worker instances are caught by the TableList check in step 1, not
  by the `requestId`.
- **Tables, minimums and nights are config, not data.** Changing them means
  editing `config/venue.js` and deploying.
- **US phone numbers**, or international with a leading `+`. No email.
- **Staff waitlist auth is a shared passcode**, not per-user accounts.

## Deploying

`npm run deploy` publishes the Worker with `wrangler`. It needs a Cloudflare
account and the `TABLELIST_API_KEY` and `WAITLIST_STAFF_KEY` secrets, so it is
for the venue, not for reviewers. The full runbook is in
[`docs/OPERATIONS.md`](docs/OPERATIONS.md).
