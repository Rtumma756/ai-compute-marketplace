// Regression suite — node tests/regression.mjs
// Covers every item in QUALITY-BAR.md that can be checked without a browser.
// Phone-only items (swipe, 390px layout, tap flows) are marked PHONE and
// verified by the live check + the user's phone test, never claimed here.
import {
  seedState, seedListings, computeTotalCents, formatMoney, formatPerGpuHour,
  isWindowOpen, isBookable, filterListings, sortListings, validateBooking,
  createReservation, transitionReservation, myListings, reservationsForMyListings,
  setListingPaused, setListingPrice, usageProgress, totals, MY_PROVIDER, GPU_TYPES,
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

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
