// Regression suite — node tests/regression.mjs
// Covers every item in QUALITY-BAR.md that can be checked without a browser.
// Phone-only items (swipe, 390px layout, tap flows) are marked PHONE and
// verified by the live check + the user's phone test, never claimed here.
import {
  seedState, seedListings, computeTotalCents, formatMoney, formatPerGpuHour,
  isWindowOpen, isBookable, filterListings, sortListings, validateBooking,
  createReservation, transitionReservation, myListings, reservationsForMyListings,
  incomingReservations, setListingPaused, setListingPrice, usageProgress,
  usageElapsedSeconds, formatElapsed, usageLabel, totals, demoFrames, MY_PROVIDER, GPU_TYPES,
} from '../lib.js';

const TODAY = '2026-12-04';
let pass = 0, fail = 0;
function check(name, cond, extra = '') {
  if (cond) { pass++; console.log(`  PASS ${name}`); }
  else { fail++; console.log(`  FAIL ${name} ${extra}`); }
}

console.log('== pricing math (exact cents, no float drift) ==');
check('8 x 24h x $2.40 = $460.80', computeTotalCents(8, 24, 240) === 46080);
check('1 x 1h x $0.55 = $0.55', computeTotalCents(1, 1, 55) === 55);
check('16 x 720h x $3.10 = $35,712.00', computeTotalCents(16, 720, 310) === 3571200);
check('formatMoney(46080) = $460.80', formatMoney(46080) === '$460.80');
check('formatMoney(55) = $0.55', formatMoney(55) === '$0.55');
check('per-GPU-hour label', formatPerGpuHour(240) === '$2.40/GPU-hr');

console.log('== seed data ==');
const seed = seedListings();
check('10 seed listings', seed.length === 10);
check('all GPU types known', seed.every((l) => GPU_TYPES.includes(l.gpu)));
check('all prices > 0', seed.every((l) => l.priceCents > 0));
check('available never exceeds total', seed.every((l) => l.available <= l.total));
check('3 listings belong to my provider', seed.filter((l) => l.provider === MY_PROVIDER).length === 3);
check('seed totals: 268 GPUs listed', seed.reduce((s, l) => s + l.total, 0) === 268);
check('H100 cheapest is $2.25 (Cologix)', Math.min(...seed.filter((l) => l.gpu === 'H100 80GB').map((l) => l.priceCents)) === 225);

console.log('== availability window ==');
const l1 = seed[0];
check('window open inside range', isWindowOpen(l1, '2026-12-20') === true);
check('window closed before start', isWindowOpen(l1, '2026-12-01') === false);
check('window closed after end', isWindowOpen(l1, '2027-02-01') === false);
check('bookable when open + stock', isBookable(l1, TODAY) === true);
check('not bookable when paused', isBookable({ ...l1, paused: true }, TODAY) === false);
check('not bookable when sold out', isBookable({ ...l1, available: 0 }, TODAY) === false);

console.log('== filtering ==');
check('GPU filter H100 returns 3', filterListings(seed, { gpu: 'H100 80GB' }, TODAY).length === 3);
check('region filter Mississauga returns 2', filterListings(seed, { region: 'Mississauga' }, TODAY).length === 2);
check('max price $1.00 returns 4', filterListings(seed, { maxPriceCents: 100 }, TODAY).length === 4);
check('min available 20 returns 4', filterListings(seed, { minAvailable: 20 }, TODAY).length === 4);
check('query "equinix" returns 2', filterListings(seed, { query: 'equinix' }, TODAY).length === 2);
check('query "scarborough" returns 1', filterListings(seed, { query: 'scarborough' }, TODAY).length === 1);
check('combined GPU + price filter returns 1', filterListings(seed, { gpu: 'L40S', maxPriceCents: 92 }, TODAY).length === 1);
check('no filters returns all 10', filterListings(seed, {}, TODAY).length === 10);
check('impossible filter returns 0', filterListings(seed, { gpu: 'H200', region: 'Vaughan' }, TODAY).length === 0);

console.log('== sorting ==');
const byPrice = sortListings(seed, 'price-asc');
check('price-asc first is A10 $0.45', byPrice[0].gpu === 'A10' && byPrice[0].priceCents === 45);
check('price-asc last is H200 $3.10', byPrice[byPrice.length - 1].gpu === 'H200');
const byAvail = sortListings(seed, 'avail-desc');
check('avail-desc first has 40 free', byAvail[0].available === 40);

console.log('== booking validation ==');
check('valid booking passes', validateBooking(l1, 4, 24, TODAY) === null);
check('0 GPUs rejected', validateBooking(l1, 0, 24, TODAY) !== null);
check('more GPUs than available rejected', validateBooking(l1, 33, 24, TODAY) === 'Only 32 GPUs left on this listing.');
check('0 hours rejected', validateBooking(l1, 4, 0, TODAY) !== null);
check('721 hours rejected (30-day cap)', validateBooking(l1, 4, 721, TODAY) !== null);
check('720 hours allowed', validateBooking(l1, 4, 720, TODAY) === null);
check('paused listing rejected', validateBooking({ ...l1, paused: true }, 4, 24, TODAY) !== null);

console.log('== reservation flow ==');
const st = seedState();
const r1 = createReservation(st, 'L1', 4, 24, TODAY);
check('reservation created', !!r1.reservation && !r1.error);
check('reservation total is 4x24x$2.40 = $230.40', r1.reservation.totalCents === 23040);
check('reservation starts pending', r1.reservation.status === 'pending');
check('availability drops 32 -> 28', st.listings.find((l) => l.id === 'L1').available === 28);
check('overbooking after partial sale rejected', createReservation(st, 'L1', 29, 1, TODAY).error !== undefined);
const bad = createReservation(st, 'L1', 99, 1, TODAY);
check('failed booking leaves availability untouched', st.listings.find((l) => l.id === 'L1').available === 28 && bad.error !== undefined);
check('pending -> confirmed ok', transitionReservation(st, r1.reservation.id, 'confirmed').ok === true);
check('confirmed -> active ok', transitionReservation(st, r1.reservation.id, 'active').ok === true);
check('active -> completed ok', transitionReservation(st, r1.reservation.id, 'completed').ok === true);
check('completed is terminal', transitionReservation(st, r1.reservation.id, 'cancelled').error !== undefined);
const r2 = createReservation(st, 'L5', 2, 10, TODAY).reservation;
check('second reservation id increments', r2.id === 'R0002');
check('cancel releases GPUs (L5 8 -> 6 -> 8)', (() => {
  const before = st.listings.find((l) => l.id === 'L5').available;
  transitionReservation(st, r2.id, 'cancelled');
  return before === 6 && st.listings.find((l) => l.id === 'L5').available === 8;
})());
check('cancelled is terminal', transitionReservation(st, r2.id, 'confirmed').error !== undefined);
check('pending -> active rejected (must confirm first)', (() => {
  const r3 = createReservation(st, 'L7', 1, 1, TODAY).reservation;
  return transitionReservation(st, r3.id, 'active').error !== undefined;
})());

console.log('== provider dashboard ==');
check('myListings returns 3', myListings(st).length === 3);
check('pause my listing ok', setListingPaused(st, 'L5', true).ok === true);
check('paused listing no longer bookable', isBookable(st.listings.find((l) => l.id === 'L5'), TODAY) === false);
check('cannot pause someone else\'s listing', setListingPaused(st, 'L1', true).error !== undefined);
check('reprice my listing ok', setListingPrice(st, 'L5', 60).ok === true);
check('new price applies', st.listings.find((l) => l.id === 'L5').priceCents === 60);
check('reprice below $0.05 rejected', setListingPrice(st, 'L5', 4).error !== undefined);
check('cannot reprice someone else\'s listing', setListingPrice(st, 'L1', 100).error !== undefined);
check('reservationsForMyListings sees my bookings', (() => {
  setListingPaused(st, 'L5', false);
  createReservation(st, 'L8', 2, 5, TODAY);
  return reservationsForMyListings(st).length >= 1;
})());

console.log('== usage progress ==');
const activeRes = { status: 'active', hours: 10, startedAt: new Date(Date.now() - 5 * 3600_000).toISOString() };
check('5h into 10h = 50%', Math.abs(usageProgress(activeRes, Date.now()) - 0.5) < 0.01);
check('pending reservation = 0% progress', usageProgress({ status: 'pending', hours: 10 }, Date.now()) === 0);
check('progress caps at 100%', usageProgress({ status: 'active', hours: 1, startedAt: new Date(Date.now() - 5 * 3600_000).toISOString() }, Date.now()) === 1);

console.log('== dashboard totals ==');
const t = totals(st);
check('open reservations counted', t.openReservations === 2); // R0001 completed, R0003 pending, R0004 pending
check('committed spend is exact cents', t.committedCents === 45 + 2 * 5 * 90); // R0003: 1x1x$0.45; R0004: 2x5x$0.90
check('total GPUs listed is 268', t.totalGpusListed === 268);

// --- Dec 4 fix round: 6 bugs found by the live browser tap-through ---

console.log('== BUG 1: demo strip total must match the live catalogue ==');
// Cheapest H100 is Cologix $2.25 -> 4 x 24h = $216.00 (was hard-coded $230.40, the Equinix $2.40 price).
const frames = demoFrames(seedListings());
check('demo example total is $216.00 (4x24h at cheapest H100 $2.25)', frames[1].lines[1][1].includes('$216.00'));
check('demo example total equals computed cheapest-H100 total', frames[1].lines[1][1] === `Total ${formatMoney(computeTotalCents(4, 24, 225))} — request sent`);

console.log('== BUG 2: provider inbox covers reservations on ANY listing ==');
const st2 = seedState();
const other = createReservation(st2, 'L2', 4, 24, TODAY).reservation; // Cologix, not my provider
check('reservation on another provider\'s listing created', !!other && other.provider === 'Cologix');
check('old my-listings inbox misses it (why the bug existed)', reservationsForMyListings(st2).length === 0);
check('provider inbox now sees it', incomingReservations(st2).some((r) => r.id === other.id));
check('it can be confirmed from the provider inbox', transitionReservation(st2, other.id, 'confirmed').ok === true);
check('it can then be started from the provider inbox', transitionReservation(st2, other.id, 'active').ok === true);

console.log('== BUG 3: usage visibly advances from the first seconds ==');
const T0 = Date.parse('2026-12-04T12:00:00.000Z');
const justStarted = { status: 'active', hours: 24, startedAt: new Date(T0).toISOString() };
check('30s into 24h is ~0.03% (rounds to 0% as an integer)', Math.abs(usageProgress(justStarted, T0 + 30_000) * 100 - 0.0347) < 0.001);
check('elapsed seconds at +30s is 30', usageElapsedSeconds(justStarted, T0 + 30_000) === 30);
check('label shows 1 decimal place + elapsed time', usageLabel(justStarted, T0 + 30_000) === '0.0% · 30s used of 24h');
check('label after 90s', usageLabel(justStarted, T0 + 90_000) === '0.1% · 1 min used of 24h');
check('formatElapsed 59s', formatElapsed(59) === '59s');
check('formatElapsed 60s', formatElapsed(60) === '1 min');
check('formatElapsed 2h15m', formatElapsed(2 * 3600 + 15 * 60) === '2h 15m');

console.log('== BUG 4: header free-GPU count equals the sum of the visible cards ==');
// H100 + max $2.50: L1 32 + L2 16 + L10 4 = 52 (the demo strip used to hard-code 56).
const h100cheap = filterListings(seedListings(), { gpu: 'H100 80GB', maxPriceCents: 250 }, TODAY);
check('H100 + max $2.50 filter returns 3 listings', h100cheap.length === 3);
check('their free GPUs sum to 52', h100cheap.reduce((s, l) => s + l.available, 0) === 52);
check('demo strip match line agrees (52, not 56)', frames[0].lines[1][1] === '3 listings match — 52 GPUs free');

console.log('== BUG 5: reset restores the exact seed data ==');
// Pure-logic half: a fresh seed after activity equals the original seed.
// (The DOM half — two-tap reset clears localStorage, badge and bookings —
// is verified by the headless browser check; native confirm() is gone.)
const st3 = seedState();
createReservation(st3, 'L1', 4, 24, TODAY);
setListingPrice(st3, 'L5', 60);
const fresh = seedState();
check('reset seed has no reservations', fresh.reservations.length === 0);
check('reset seed restarts ids at R0001', fresh.seq === 1);
check('reset seed listings equal the original seed', JSON.stringify(fresh.listings) === JSON.stringify(seedListings()));

console.log('== BUG 6: demo strip is labelled an example, no colliding ids ==');
const framesText = JSON.stringify(frames);
check('no demo frame uses a real-looking reservation id', !/R\d{4}/.test(framesText));
check('no demo frame mentions R0001', !framesText.includes('R0001'));
check('third frame is explicitly an example', frames[2].lines[0][1].includes('Example') && frames[2].caption.includes('example'));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
