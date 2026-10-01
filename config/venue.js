// THE ONE PLACE TO EDIT tables, minimums, events and venue copy.
// Nothing else in the app hard-codes a table, a minimum or a date.

export const venue = {
  name: 'The Lobby Social',
  city: 'Austin, Texas',
  timezone: 'America/Chicago',
  // Shown on the info and success screens. Leave '' to hide.
  contactLine: 'Questions? Reply to the text you received from us.',
  dressCode: 'Upscale nightlife attire. No athletic wear, shorts or flip-flops.',
  policies: [
    '21+ with valid government-issued ID.',
    'Bottle minimums apply per table and are due at the venue.',
    'Please arrive on time. Tables may be released if your party is late.',
    'Management reserves the right to refuse entry.',
  ],
  bookingInfo: 'Choose your table, tell us who is coming, and you are booked. No payment is taken online.',
};

// Categories only carry display copy. The bottle minimum lives on each table,
// so changing a minimum is a one-number edit below.
export const categories = {
  floor: { label: 'Floor Tables', blurb: 'Main floor, beside the dance floor.' },
  dj: { label: 'DJ Tables', blurb: 'Front row, either side of the DJ booth.' },
};

// Floor plans are drawn on a 100 x 68 grid. position is the top-left corner.
//
// tablelistIds / tablelistName are the real identifiers read from The Lobby's
// Tablelist account (see TABLELIST_INTEGRATION_NOTES.md). They never reach the
// browser. localId is what the browser sends back.
//
// Each table has TWO Tablelist IDs because the account uses two ID sets, and
// which one applies depends on the night:
//   set 0: nights up to Sep 17 2026, and Oct 9-10 2026
//   set 1: Sep 18 - Oct 3 2026
// The server works out the right set from that night's existing reservations.
// To force one for an event, add `idSet: 0` or `idSet: 1` to the event below.
const T = (localId, tablelistIds, category, x, y, extra = {}) => ({
  localId,
  tablelistIds,
  tablelistName: localId,
  displayName: category === 'dj' ? `DJ Table ${localId.slice(2)}` : `Table ${localId.slice(1)}`,
  label: localId,
  category,
  minimumCapacity: category === 'dj' ? 8 : 6,
  maximumCapacity: category === 'dj' ? 10 : 8,
  bottleMinimum: category === 'dj' ? 3 : 2,
  description: category === 'dj' ? 'Front row at the DJ booth' : 'Main floor',
  shape: 'rect',
  position: { x, y },
  width: 12,
  height: category === 'dj' ? 16 : 14,
  active: true,
  ...extra,
});

export const floorPlans = {
  main: {
    width: 100,
    height: 68,
    // Non-bookable landmarks, for orientation only.
    fixtures: [
      { label: 'Bar', shape: 'rect', x: 2, y: 3, width: 22, height: 7 },
      { label: 'Stairs', shape: 'rect', x: 80, y: 3, width: 18, height: 7 },
      { label: 'Dance', shape: 'rect', x: 43, y: 17, width: 14, height: 22 },
      { label: 'DJ', shape: 'circle', x: 43, y: 47, width: 14, height: 14 },
    ],
    tables: [
      T('F1', ['6fd1087e43f1329e', '4bd473f6eb88a272'], 'floor', 2, 21),
      T('F2', ['71b3f896e7064f18', '8547510646ac6a44'], 'floor', 15, 21),
      T('F3', ['c839efb773c93eae', 'acf8f13ccb33737a'], 'floor', 28, 21),
      T('F4', ['3e8c9113eb888f78', 'db75692240c60eb1'], 'floor', 60, 21),
      T('F5', ['59f614f951c134d8', '8c7c1ffb5350449f'], 'floor', 73, 21),
      T('F6', ['e72c188ba554efa4', '99722036a817ba27'], 'floor', 86, 21),
      T('DJ1', ['9693d30168edc6b6', 'a305c3d9fa7febc6'], 'dj', 2, 46),
      T('DJ2', ['fbd811b5cadc32e5', '691a833eac6e92ac'], 'dj', 15, 46),
      T('DJ3', ['7b163d6728b074ba', '3b04c614662955f7'], 'dj', 28, 46),
      T('DJ4', ['e1a897d02fe65655', '3730d820b3f407b2'], 'dj', 60, 46),
      T('DJ5', ['2eb19335f9cc58c4', '85c3c44702e3ff35'], 'dj', 73, 46),
      T('DJ6', ['df88759c14a692f1', '5dc07053475d7832'], 'dj', 86, 46),
      // Also exist in Tablelist but are not on the map: DJ, P1, P2 (set 0 only)
      // and S1, S2 (set 1 only). Their IDs are in TABLELIST_INTEGRATION_NOTES.md.
    ],
  },
};

// Each event has its own link: /book?event=<id>
// tableOverrides changes any table field for that night only, e.g.
//   tableOverrides: { DJ1: { bottleMinimum: 5 }, F6: { active: false } }
export const events = {
  'fri-oct-9': {
    title: 'Friday Night',
    date: '2026-10-09',
    doors: '10 PM',
    floorPlan: 'main',
    tableOverrides: {},
  },
  'sat-oct-10': {
    title: 'Saturday Night',
    date: '2026-10-10',
    doors: '10 PM',
    floorPlan: 'main',
    tableOverrides: {},
  },
};

// Used when the link has no ?event=
export const defaultEventId = 'fri-oct-9';
