# The waitlist

A waitlist for sold-out nights at The Lobby Social Bar. Guests join from
[/waitlist](https://lobby-booking.plain-wood-cd17.workers.dev/waitlist) (open to
try); staff work the list from `/waitlist-staff`, behind a passcode. It runs on
the same Cloudflare Worker as the booking page and stores entries in Cloudflare
D1.

## The problem

When every table was booked, a guest who still wanted one had nowhere to go but
a text to whoever they knew on staff. Staff had no shared list, no order to call
people in, and no record afterwards of who had asked. TableList, the venue's
reservation system, has no waitlist for table reservations, so this lives beside
it rather than inside it.

## What a guest does

Pick a night from a calendar, then give first and last name, phone, party size
and a bottle commitment (1, 2, 3 or 4+). Only open nights can be picked: Thursday
to Saturday, up to eight weeks ahead, plus any extra nights and minus any closed
ones set in `config/venue.js`. There is no login and nothing to pay.

## What staff see

One list, tonight first, then future nights grouped by date, each in sign-up
order. Every card shows when the guest joined. A live wait timer appears only for
guests who signed up on the night they asked for, because "waiting 3 days" means
nothing at the door. The page refreshes itself every 30 seconds.

**Remove** takes one guest off with an 8-second Undo. **Refresh** clears the list
for every night, after a confirm; there is no undo for it on the page, but the
rows stay in the database. A link ending in `#key=PASSCODE` signs a phone
in, and the passcode is remembered on that device.

## Decisions

- **A night ends at 3am, not midnight.** A guest joining at 1am Saturday is
  asking about Friday night. `lib/nights.js` shifts the clock back three hours in
  Austin time before taking the date, the same business-date rule the venue's
  nightly reconciliation uses.
- **Same phone, same night keeps its place.** Signing up twice does not create a
  second entry or move the guest to the back; it returns "already on the list".
  The same phone on a different night is a new entry.
- **Nothing is deleted.** Remove and Refresh set a status (`removed`, with a
  timestamp), so the database keeps a full history of who asked for which night.
  Undo works because the row is still there.
- **The night is validated on the server.** A guest cannot join for a past,
  closed or out-of-range night by editing the request; the server checks the
  night against the same open-night list the calendar uses.
- **Guest input is cleaned and bounded.** Names are trimmed and capped at 40
  characters, phone numbers are normalised to E.164, party size must be 1 to
  100, and the bottle commitment must be one of the four options.
- **Bots are dropped quietly.** A hidden `website` field is never filled by a
  person; a submission that fills it gets a normal-looking success and is not
  stored.
- **Staff endpoints need the passcode** (`WAITLIST_STAFF_KEY`, a Worker secret).
  The guest endpoints can only add an entry and list open nights; they cannot read
  the list.
- **Two interchangeable stores.** Production uses D1; tests and the local dev
  server use an in-memory store with the same interface (`lib/waitlist.js`), so
  the waitlist runs locally with no Cloudflare account.

## Code

| Path | What it is |
|---|---|
| [`public/waitlist.html`](../public/waitlist.html), [`waitlist.js`](../public/waitlist.js) | The guest page. |
| [`public/waitlist-staff.html`](../public/waitlist-staff.html), [`waitlist-staff.js`](../public/waitlist-staff.js) | The staff page: polling, Remove with Undo, Refresh. |
| [`api/waitlist.js`](../api/waitlist.js) | Request handling: join, list, remove or restore, clear. |
| [`lib/waitlist.js`](../lib/waitlist.js) | Validation, and the D1 and in-memory stores. |
| [`lib/nights.js`](../lib/nights.js) | Which night it is, and which nights are open. |
| [`migrations/`](../migrations) | The D1 schema. |
| [`test/waitlist.test.mjs`](../test/waitlist.test.mjs) | 11 tests covering the rules above. |

## Try it locally

```
npm ci
npm run dev:mock
```

Then open `http://localhost:3000/waitlist` and `http://localhost:3000/waitlist-staff`
(passcode `dev`). The local list is kept in memory and forgotten when the server
stops.

## Limits

- **Staff sign in with one shared passcode**, not per-person accounts, so the
  list does not record who removed or seated a guest. The passcode comparison is
  a plain string comparison, not constant-time.
- **No messages are sent.** Staff call or text guests themselves; the waitlist
  does not notify anyone when a table opens.
- **The list is not connected to TableList.** Seating a guest from the waitlist
  means booking them in TableList separately.
- **No rate limiting** beyond the honeypot. The page is public.
- **Guest phone numbers are stored in plain form** in D1 so staff can call them.
  There is no automatic deletion of old entries.
