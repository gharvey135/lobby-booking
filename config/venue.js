// THE ONE PLACE TO EDIT tables, minimums, bookable nights and venue copy.
// Nothing else in the app hard-codes a table, a minimum or a date.

export const venue = {
  name: 'The Lobby Social Bar',
  city: 'Austin, Texas',
  timezone: 'America/Chicago',
  // Shown on the info and success screens. Leave '' to hide.
  contactLine: 'Questions? Text 410-599-6168 to connect with our Manager.',
  dressCode: 'Upscale attire. No athletic wear, shorts, cut-offs, sandals or flip-flops.',
  policies: [
    '21+ with valid government-issued ID.',
    'Bottle minimums apply per table and are due at the venue.',
    'Please arrive before 12AM. Tables may be released if your party arrives after 1AM.',
    'Management reserves the right to refuse entry.',
  ],
  bookingInfo: 'Choose your table, tell us who is coming, and you are booked. No payment is taken online.',
  // Linked after the line above as "View our Bottle Menu." The page is
  // public/menu.html, which shows menu-1.jpg and menu-2.jpg. Set url to '' to hide.
  bottleMenu: { label: 'Bottle Menu', url: '/menu.html' },
};

// Categories only carry display copy. The bottle minimum lives on each table,
// so changing a minimum is a one-number edit below.
export const categories = {
  floor: { label: 'Floor Tables', blurb: 'Main floor, beside the dance floor.' },
  dj: { label: 'DJ Tables', blurb: 'Front row, either side of the DJ booth.' },
};

// Floor plans are drawn on a 100 x 65 grid. position is the top-left corner of
// the box the table sits in. shape is 'rect', 'diamond' or 'circle'.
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
// S1 and S2 have only ever appeared in set 1, hence the null.
const DEFAULTS = {
  floor: { bottleMinimum: 2, description: 'Main floor' },
  dj: { bottleMinimum: 3, description: 'Front row at the DJ booth' },
};
const T = (localId, tablelistIds, category, shape, x, y, size, extra = {}) => ({
  localId,
  tablelistIds,
  tablelistName: localId,
  displayName: category === 'dj' ? `DJ Table ${localId.slice(2)}` : `Table ${localId}`,
  label: localId,
  category,
  minimumCapacity: 1,
  maximumCapacity: 10,
  ...DEFAULTS[category],
  shape,
  position: { x, y },
  width: size,
  height: size,
  active: true,
  ...extra,
});

export const floorPlans = {
  main: {
    width: 100,
    height: 65,
    // Landmarks that cannot be booked, for orientation only.
    fixtures: [
      { label: 'Front door', shape: 'rect', x: 80, y: 1, width: 15, height: 4.5 },
      { label: 'Dance', shape: 'rect', x: 40.7, y: 19.2, width: 20.5, height: 20.3 },
      { label: '', shape: 'rect', solid: true, x: 43.1, y: 48.6, width: 14.3, height: 1.4 },
      { label: 'DJ', shape: 'rect', x: 45.7, y: 52.3, width: 9.1, height: 9.1 },
    ],
    tables: [
      T('F5', ['59f614f951c134d8', '8c7c1ffb5350449f'], 'floor', 'diamond', 9.15, 17.65, 11.9),
      T('F6', ['e72c188ba554efa4', '99722036a817ba27'], 'floor', 'diamond', 2.85, 25.15, 11.9),
      T('F4', ['3e8c9113eb888f78', 'db75692240c60eb1'], 'floor', 'diamond', 15.35, 25.15, 11.9),
      T('F2', ['71b3f896e7064f18', '8547510646ac6a44'], 'floor', 'diamond', 70.55, 16.45, 11.9),
      T('F3', ['c839efb773c93eae', 'acf8f13ccb33737a'], 'floor', 'diamond', 64.25, 23.95, 11.9),
      T('F1', ['6fd1087e43f1329e', '4bd473f6eb88a272'], 'floor', 'diamond', 76.85, 23.95, 11.9),
      T('S1', [null, 'ccafe926ea45ac14'], 'floor', 'circle', 91.5, 22.2, 8),
      T('S2', [null, '2a8045ef74e38dc3'], 'floor', 'circle', 91.5, 31.1, 8),
      T('DJ6', ['df88759c14a692f1', '5dc07053475d7832'], 'dj', 'rect', 2.5, 51.2, 11.4),
      T('DJ5', ['2eb19335f9cc58c4', '85c3c44702e3ff35'], 'dj', 'rect', 15.1, 51.2, 11.4),
      T('DJ4', ['e1a897d02fe65655', '3730d820b3f407b2'], 'dj', 'rect', 27.6, 51.2, 11.4),
      T('DJ3', ['7b163d6728b074ba', '3b04c614662955f7'], 'dj', 'rect', 61.5, 51.2, 11.4),
      T('DJ2', ['fbd811b5cadc32e5', '691a833eac6e92ac'], 'dj', 'rect', 74.1, 51.2, 11.4),
      T('DJ1', ['9693d30168edc6b6', 'a305c3d9fa7febc6'], 'dj', 'rect', 86.6, 51.2, 11.4),
    ],
  },
};

// Which nights a guest can pick. The date they choose is the date the
// reservation is created on in Tablelist.
export const schedule = {
  openWeekdays: [4, 5, 6], // 0 = Sunday ... 4 = Thursday, 5 = Friday, 6 = Saturday
  weeksAhead: 8, // how far in advance guests can book
  doors: '10 PM',
  floorPlan: 'main',
  closedDates: [], // open weekdays to hide, e.g. ['2026-11-26']
  extraDates: [], // other nights to offer, e.g. a Sunday: ['2026-12-31']
  // Anything different about one night. All fields optional, e.g.
  //   '2026-10-31': {
  //     title: 'Halloween',
  //     doors: '9 PM',
  //     tableOverrides: { DJ1: { bottleMinimum: 5 }, F6: { active: false } },
  //     idSet: 0,   // force a Tablelist ID set for this night
  //   },
  nights: {},
};
