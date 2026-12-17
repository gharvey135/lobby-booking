# Operations runbook

How to run, change and deploy the booking page and waitlist day to day. Written
for the venue owner and managers. For what the system is and how it works, see
the [README](../README.md). All commands run from the repo folder.

## Run it on your Mac

From the repo folder:

```
npm ci
npm run dev:mock
```

Open http://localhost:3000/book. To see it at phone size, open it in Safari and
use Develop → Enter Responsive Design Mode, or open the same address on your
phone while on the same Wi-Fi using your Mac's IP address.

Run the tests with `npm test`.

## Mock mode

`npm run dev:mock` uses a pretend Tablelist, so you can click through
everything without touching the real account. It has three built-in situations:

| Pick this table | What happens |
|---|---|
| **F2** or **DJ5** | Already reserved: you get the "just reserved" message and the replacement map. |
| **DJ6** | The first Confirm fails as if Tablelist were down. Tap **Try again** and it works. |
| Any other | Books normally. Book the same table again with a different phone number and it is refused. |

Mock bookings are forgotten when you stop the server.

## Settings (environment variables)

| Name | Value | Notes |
|---|---|---|
| `TABLELIST_MODE` | `mock` or `live` | Anything other than `live` means mock, so a missing setting can never write to the real account. |
| `TABLELIST_API_KEY` | your Tablelist key | From TablelistPro → Organization → API Keys. Only needed for `live`. |
| `TABLELIST_VENUE_ID` | `397b6b81c74e83d2` | The Lobby at 6W. |
| `TABLELIST_NOTES_IN_NAME` | `1` (default) or `0` | See "Notes and planned bottles" in the [README](../README.md#notes-and-planned-bottles). |

On your Mac these live in `.env.local`, which is already set up with your key
and is ignored by Git. `.env.example` shows the format with no secrets.

`npm run dev` uses whatever `.env.local` says (currently **live**).
`npm run dev:mock` always uses mock.

## Changing tables and minimums

Open `config/venue.js`. Each table is one line:

```js
T('F5', ['59f614f951c134d8', '8c7c1ffb5350449f'], 'floor', 'diamond', 9.15, 17.65, 11.9),
```

That is: name, its Tablelist IDs (do not change these), category, shape
(`rect`, `diamond` or `circle`), position on the map (left, top, on a
100 × 65 grid) and size.

Every table seats up to 10. Floor tables (F1–F6, S1, S2) have a 2 bottle
minimum and DJ tables (DJ1–DJ6) have 3. Those defaults are in `DEFAULTS` and
`T` just above the table list. To change one table, add fields at the end:

```js
T('DJ1', [...], 'dj', 'rect', 86.6, 51.2, 11.4, { bottleMinimum: 5, maximumCapacity: 12 }),
```

To take a table off the map add `{ active: false }`. The dance floor, DJ booth
and front door are in `fixtures` and cannot be booked.

## Changing the bottle menu

The "Bottle Menu" link on the first screen opens a menu page
(`public/menu.html`) showing two images, `public/menu-1.jpg` and
`public/menu-2.jpg`. To update the menu, export each page of the new menu as
a JPEG about 820 pixels wide and save them over those two files.

## Changing which nights can be booked

In the same file, under `schedule`:

```js
openWeekdays: [4, 5, 6],   // Thursday, Friday, Saturday
weeksAhead: 8,             // how far ahead guests can book
doors: '10 PM',
closedDates: [],           // e.g. ['2026-11-26'] to hide a night
extraDates: [],            // e.g. ['2026-12-31'] to add one
nights: {},                // anything different about one night
```

Guests see every open night from today through `weeksAhead`. For a night with
a different doors time, a name, or different minimums:

```js
nights: {
  '2026-10-31': { title: 'Halloween', doors: '9 PM', tableOverrides: { DJ1: { bottleMinimum: 5 } } },
},
```

The plain link `https://your-site/book` opens on the next open night. To send
a guest straight to a night, add the date: `/book?date=2026-10-09`. They can
still change it.

## Connecting Tablelist for real

1. Read "Test booking after a Tablelist change" below and do the test booking.
2. Set `TABLELIST_MODE=live` and the key (locally in `.env.local`; on the
   live site they are already set, see below).

Never put the key in any file other than `.env.local`. It is never sent to the
guest's phone.

## The live site (Cloudflare)

The site runs on Cloudflare as a Worker named `lobby-booking`, separate from
the other Lobby workers:

**https://lobby-booking.plain-wood-cd17.workers.dev/book**

To send a guest straight to a night, add the date:
`.../book?date=2026-10-09`.

After any change (tables, minimums, nights, wording, menu images), publish it from the repo folder:

```
npm test
npm run deploy
```

Settings live in `wrangler.jsonc`. The Tablelist key is stored as a Cloudflare
secret and is not in any file here; to replace it run
`npx wrangler secret put TABLELIST_API_KEY` and paste the new key.

To pause real bookings, change `TABLELIST_MODE` to `"mock"` in
`wrangler.jsonc` and run `npm run deploy`. The page then shows a yellow
"Test mode" banner and books nothing. Change it back to `"live"` to resume.

To see what guests attempted and what came back: `npx wrangler tail`.

## Test booking after a Tablelist change

Tablelist offers this account no test environment. This was the one-time
check before launch; repeat it after any change to how reservations are
written (`lib/reserve.js`, `lib/tablelist.js`, table IDs in `config/venue.js`):

1. Add a throwaway date far in the future to `extraDates` in `config/venue.js`.
2. Run `npm run dev`, pick that date, and book a table as yourself.
3. In Tablelist, check the reservation is on the right night, on the right
   table on the floor plan, with the name, phone and party size.
4. Cancel it in Tablelist and remove the throwaway date.

If step 3 looks wrong, do not go live; the details are in
`TABLELIST_INTEGRATION_NOTES.md`.

## Assumptions to check

These were chosen to get a working page and are all in `config/venue.js`:

- **Venue copy** (dress code, policies, booking blurb, contact line) and the
  **10 PM doors time** are yours to edit at the top of `config/venue.js`.
- **Open nights** are Thursday, Friday and Saturday, bookable up to 8 weeks
  ahead, including tonight. That is taken from the nights your Tablelist
  history has reservations on.
- Guests cannot book more people than a table's maximum; they are told to pick
  a larger table or text the venue.
- US phone numbers, or international with a leading `+`. Email is not asked for.
- The page is not password protected. Anyone with the link can book. A hidden
  field blocks simple bots; there is no other rate limiting.

## Waitlist (for sold-out nights)

- Guest link to share: `/waitlist`. Guests pick a night (Thu, Fri or Sat, up to eight weeks ahead) and give first and last name, phone, party size and a bottle commitment of 1, 2, 3 or 4+.
- A night runs until 3am the next morning, Austin time, so 1am Saturday is still Friday night. See `lib/nights.js`. Closed and extra nights come from `schedule` in `config/venue.js`.
- Guests pick the date from a month calendar; only open nights (8 weeks ahead) can be tapped.
- Staff list: `/waitlist-staff`. "Tonight" is on top on open nights, then a "Future Waitlist" divider grouped by date. A live wait timer shows only for guests who signed up on the night they asked for; every card shows the join time. It updates itself every 30 seconds.
- **Remove** takes one guest off immediately, with an 8-second Undo. **Refresh** asks to confirm, then clears everyone on every night. Rows are kept in the database as `removed`, never deleted.
- The staff passcode is the `WAITLIST_STAFF_KEY` secret, with a local copy in `.waitlist-staff-key`, which is gitignored. A link ending in `#key=PASSCODE` signs a phone in, and the passcode is remembered on that device.
- Storage is the D1 database `lobby-waitlist`, with the schema in `migrations/`. Apply new migrations with `npx wrangler d1 migrations apply lobby-waitlist --remote`.
- The same phone number signing up twice for the same night keeps its original place.
- Locally (`npm run dev:mock` or `npm run dev`) the waitlist is kept in memory and forgotten when the server stops. The staff passcode there is `dev` unless `WAITLIST_STAFF_KEY` is set.
