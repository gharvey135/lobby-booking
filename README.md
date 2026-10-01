# The Lobby Social — table booking page

A mobile web page a guest opens from a text message:

**pick a table → enter name, phone and party size → confirm → the reservation
appears in Tablelist.** No app, no login, no payment.

Staff do not re-type anything. Tablelist stays the only record of reservations.

## How it behaves

- The first screen shows the whole floor map and each table's bottle minimum.
  It never shows which tables are taken.
- Availability is checked when the guest taps **Confirm & Reserve**.
- If the table has been taken in the meantime, the guest sees "That table was
  just reserved. Please choose another table." and the map then shows which
  tables are still open. Everything they typed is kept.
- The confirmation screen only appears after Tablelist has accepted the
  reservation.

## What is in this folder

| Path | What it is |
|---|---|
| `config/venue.js` | **The file you edit.** Tables, minimums, capacities, map positions, events, dress code, policies. |
| `public/` | The page the guest sees (`index.html`, `app.js`, `styles.css`). |
| `api/event.js` | Sends the table catalog to the page. |
| `api/reservations.js` | Receives the booking and talks to Tablelist. |
| `lib/reserve.js` | The booking rules: check, create, re-check. |
| `lib/tablelist.js` | The real Tablelist connection. The only file that touches the API key. |
| `lib/mock.js` | A pretend Tablelist for testing. |
| `test/` | Automated tests of the booking rules. |
| `TABLELIST_INTEGRATION_NOTES.md` | What was verified about Tablelist's API and what was not. |

There is no database and nothing to install. It needs Node.js 20 or newer.

## Run it on your Mac

```
cd ~/lobby-booking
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
| `TABLELIST_NOTES_IN_NAME` | `1` (default) or `0` | See "Notes and planned bottles" below. |

On your Mac these live in `.env.local`, which is already set up with your key
and is ignored by Git. `.env.example` shows the format with no secrets.

`npm run dev` uses whatever `.env.local` says (currently **live**).
`npm run dev:mock` always uses mock.

## Changing tables and minimums

Open `config/venue.js`. Each table is one line:

```js
T('F1', ['6fd1087e43f1329e', '4bd473f6eb88a272'], 'floor', 2, 21),
```

That is: name, its two Tablelist IDs (do not change these), category, and its
position on the map (left, top) on a 100 × 68 grid.

Floor tables default to 6–8 guests and a 2 bottle minimum, DJ tables to 8–10
guests and 3 bottles. To change one table, add the fields at the end:

```js
T('DJ1', [...], 'dj', 2, 46, { bottleMinimum: 5, maximumCapacity: 12, description: 'Best seat in the house' }),
```

To change every table in a category, edit the defaults inside `T` at the top
of the same file. To take a table off the map add `{ active: false }`.

## Changing the date or adding a night

In the same file, under `events`:

```js
'fri-oct-9': { title: 'Friday Night', date: '2026-10-09', doors: '10 PM', floorPlan: 'main', tableOverrides: {} },
```

The name on the left becomes the link: `https://your-site/book?event=fri-oct-9`.
Add a line per night. `tableOverrides` changes tables for that night only, for
example `{ DJ1: { bottleMinimum: 5 }, F6: { active: false } }`.

A link stops working the day after its date. `defaultEventId` is the night
shown when the link has no `?event=`.

## Connecting Tablelist for real

1. Read "Before going live" below and do the test booking.
2. Set `TABLELIST_MODE=live` and the key (locally in `.env.local`, in
   production in Vercel's settings).

Never put the key in any file other than `.env.local`. It is never sent to the
guest's phone.

## Deploying (Vercel)

One time:

```
cd ~/lobby-booking
vercel login
vercel link
vercel env add TABLELIST_MODE production        # type: live   (or mock to trial the site first)
vercel env add TABLELIST_API_KEY production     # paste the key
vercel env add TABLELIST_VENUE_ID production    # 397b6b81c74e83d2
vercel --prod
```

Vercel prints the site address. The booking link is that address plus
`/book?event=fri-oct-9`. After any change to `config/venue.js`, run
`vercel --prod` again.

If you would rather deploy from GitHub: push this folder to a private
repository, import it at vercel.com/new, and add the same three settings under
Project → Settings → Environment Variables. No build settings are needed.

## Before going live

Tablelist offers this account no test environment, so nothing has ever been
written to Tablelist by this app. Do this once:

1. Add a throwaway event far in the future to `config/venue.js`.
2. Run `npm run dev`, open its link, and book a table as yourself.
3. In Tablelist, check the reservation is on the right night, on the right
   table on the floor plan, with the name, phone and party size.
4. Cancel it in Tablelist and remove the throwaway event.

If step 3 looks wrong, do not go live; the details are in
`TABLELIST_INTEGRATION_NOTES.md`.

## Known Tablelist limitations

- **Tablelist does not stop double bookings.** Your own history has more than
  one reservation on the same table on the same night. So this app checks the
  night's reservations itself, before and after creating. A table counts as
  taken if it has a reservation that is not cancelled, denied or closed.
- **Tables have two sets of IDs in your account**, and which set a night uses
  varies. The app works out the right one from that night's existing
  reservations. On a night with no reservations at all it uses the first set
  and says so in the server log.
- **No notes or bottle-count field.** See below.
- **No way to list tables or minimums** from Tablelist, which is why they live
  in `config/venue.js`.
- **No "do not repeat" key** for submissions. The app prevents duplicates
  itself: the same phone number and last name on the same table and night is
  treated as the same reservation, however many times Confirm is sent.
- If someone books a table directly in Tablelist during the second or two a
  guest's booking is in flight, the later of the two is cancelled
  automatically. If that cancel fails, the server log says
  `DOUBLE BOOKING ... NEEDS STAFF ATTENTION`.

### Notes and planned bottles

Tablelist has nowhere to store these, so they are added to the reservation
name, where staff will see them:

`Georgia Smith (plans 4 btl; Birthday celebration)`

Set `TABLELIST_NOTES_IN_NAME=0` to send the plain name instead; notes and
planned bottles are then not saved anywhere.

## Assumptions to check

These were chosen to get a working page and are all in `config/venue.js`:

- **Map positions.** Laid out from `tablelist_floor_map_v6.png`: DJ1–3 and
  DJ4–6 either side of the DJ booth, F1–3 and F4–6 either side of the dance
  floor. Which physical table is which number is a guess.
- **Capacities** (6–8 floor, 8–10 DJ) and **minimums** (2 and 3 bottles) are
  the examples from the brief, not confirmed figures.
- **Dress code, policies, doors time** are placeholder wording.
- **Events** are Friday Oct 9 and Saturday Oct 10, 2026.
- Guests cannot book more people than a table's maximum; they are told to pick
  a larger table or text the venue.
- US phone numbers, or international with a leading `+`. Email is not asked for.
- The page is not password protected. Anyone with the link can book. A hidden
  field blocks simple bots; there is no other rate limiting.
