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
  seedProviders, getProvider, isProviderVerified, verificationLabel, uptime30d,
  rankJobOffers, bookedGpus, maxFreeGpus, availabilityTick, gpuStatusLine,
  reservationSpanDays, reservationDates, dayFreeGpus, calendarDays, calendarDayLabel, validateBookingDates,
  createEscrowHold, releaseEscrow, refundEscrow, migrateState,
} from '../lib.js';
import { createStore, createMemoryAdapter } from '../store.js';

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

// --- ComputeGrid 2.0 ---

console.log('== 2.0 providers & verification ==');
const providers = seedProviders();
check('5 seed providers', providers.length === 5);
check('Equinix is verified', isProviderVerified(providers.find((p) => p.name === 'Equinix')) === true);
check('Cologix is verified', isProviderVerified(providers.find((p) => p.name === 'Cologix')) === true);
check('eStruxture is NOT verified (no benchmark, health pending)', isProviderVerified(providers.find((p) => p.name === 'eStruxture')) === false);
check('Flexential IS verified but degraded (verified != healthy)', (() => {
  const f = providers.find((p) => p.name === 'Flexential');
  return isProviderVerified(f) === true && f.healthStatus === 'degraded';
})());
check('pending label names the missing benchmark', verificationLabel(providers.find((p) => p.name === 'eStruxture')).includes('no benchmark'));
check('verified label is exactly "Verified"', verificationLabel(providers.find((p) => p.name === 'Equinix')) === 'Verified');
check('Equinix 30-day uptime averages 99.98', uptime30d(providers.find((p) => p.name === 'Equinix')) === 99.98);
check('Flexential 30-day uptime averages 99.89 (one 2.9 dip)', uptime30d(providers.find((p) => p.name === 'Flexential')) === 99.89);
check('uptime history has 30 days', providers.every((p) => p.uptimeHistory.length === 30));
check('a provider with only 4 reviews is not verified', isProviderVerified({ benchmarkScore: 90, healthStatus: 'healthy', uptimeHistory: [99.9, 99.9, 99.9, 99.9, 99.9, 99.9, 99.9], reviewCount: 4 }) === false);
check('a provider with a pending health check is not verified', isProviderVerified({ benchmarkScore: 90, healthStatus: 'pending', uptimeHistory: [99.9, 99.9, 99.9, 99.9, 99.9, 99.9, 99.9], reviewCount: 10 }) === false);
check('getProvider finds Cologix benchmark 96', getProvider(seedState(), 'Cologix').benchmarkScore === 96);
check('getProvider returns null for unknown', getProvider(seedState(), 'NoSuchCo') === null);

console.log('== 2.0 smarter matching ==');
const jobA = { modelSizeGb: 70, hours: 24, gpuCount: 4, budgetCents: 25000 };
const matchA = rankJobOffers(seedListings(), jobA, TODAY);
check('job A (70GB, 4 GPU, 24h, $250): 5 eligible offers', matchA.offers.length === 5);
check('job A: 5 listings excluded (VRAM too small)', matchA.excluded === 5 && matchA.excludedReasons.vram === 5);
check('job A: top offer is eStruxture A100 (cheapest fit, $148.80)', matchA.offers[0].listing.id === 'L3' && matchA.offers[0].totalCents === 14880);
check('job A: top score is 77', matchA.offers[0].score === 77);
check('job A: second is Cologix H100 (cheapest H100)', matchA.offers[1].listing.id === 'L2');
check('job A: H200 last, over budget by $47.60', matchA.offers[matchA.offers.length - 1].listing.id === 'L6' && matchA.offers[matchA.offers.length - 1].overBudgetCents === 4760);
check('job A: every offer has a reason line', matchA.offers.every((o) => o.reasons.length >= 2));
check('job A: score parts are 0-100', matchA.offers.every((o) => Object.values(o.parts).every((v) => v >= 0 && v <= 100)));
check('job A: over-budget reason names the amount', matchA.offers[matchA.offers.length - 1].reasons.some((r) => r.includes('$47.60')));
const matchB = rankJobOffers(seedListings(), { modelSizeGb: 200, hours: 24, gpuCount: 1, budgetCents: 100000 }, TODAY);
check('job B (200GB model): no listing can run it', matchB.offers.length === 0 && matchB.excluded === 10);
const matchC = rankJobOffers(seedListings(), { modelSizeGb: 40, hours: 10, gpuCount: 8, budgetCents: 10000, gpuType: 'L40S' }, TODAY);
check('job C (L40S only): 2 offers, top is NorthStack Markham', matchC.offers.length === 2 && matchC.offers[0].listing.id === 'L8');
check('job C: top score is 71', matchC.offers[0].score === 71);
const matchD = rankJobOffers(seedListings(), { modelSizeGb: 80, hours: 24, gpuCount: 4, budgetCents: 1000 }, TODAY);
check('job D ($10 budget): offers still listed, all over budget', matchD.offers.length === 5 && matchD.offers.every((o) => o.overBudgetCents > 0));
check('job D: top is H200 on fit/rating/uptime despite price 0', matchD.offers[0].listing.id === 'L6' && matchD.offers[0].parts.price === 0);
check('matching is deterministic (same input, same order)', JSON.stringify(rankJobOffers(seedListings(), jobA, TODAY).offers.map((o) => o.listing.id)) === JSON.stringify(matchA.offers.map((o) => o.listing.id)));

console.log('== 2.0 live availability tick ==');
const seqRng = (vals) => { let i = 0; return () => vals[i++ % vals.length]; };
const stT = seedState();
check('tick moves 1 GPU on the picked listing (L1 32 -> 31)', (() => {
  const c = availabilityTick(stT, seqRng([0.05, 0.1]));
  return c && c.listingId === 'L1' && c.direction === -1 && stT.listings[0].available === 31;
})());
check('tick can move a GPU back up (L1 31 -> 32)', (() => {
  const c = availabilityTick(stT, seqRng([0.05, 0.9]));
  return c && c.direction === 1 && stT.listings[0].available === 32;
})());
check('tick records lastLiveTick', typeof stT.lastLiveTick === 'string' && stT.lastLiveTick.length > 0);
check('tick never drops a sold-out listing below 0', (() => {
  const s = { listings: [{ ...seedListings()[4], available: 0, total: 12, maintenance: 0 }], reservations: [], lastLiveTick: null };
  const c = availabilityTick(s, seqRng([0.0, 0.0]));
  return c === null && s.listings[0].available === 0;
})());
check('tick never exceeds the max free (total - maintenance - booked)', (() => {
  const s = seedState();
  createReservation(s, 'L1', 4, 24, TODAY);
  const l1 = s.listings[0];
  l1.available = maxFreeGpus(s, l1); // force to the ceiling: 64 - 0 - 4 = 60
  const c = availabilityTick(s, seqRng([0.05, 0.9])); // picks L1, direction up
  return c === null && l1.available === 60;
})());
check('bookedGpus counts live reservations only', (() => {
  const s = seedState();
  createReservation(s, 'L1', 4, 24, TODAY);
  const r = createReservation(s, 'L1', 2, 24, TODAY).reservation;
  transitionReservation(s, r.id, 'cancelled');
  return bookedGpus(s, 'L1') === 4;
})());
check('status line for L9 shows maintenance', gpuStatusLine(seedListings()[8], seedState()) === '12 free · 2 reserved · 2 in maintenance of 16');
check('status line for L1 shows free + reserved', gpuStatusLine(seedListings()[0], seedState()) === '32 free · 32 reserved of 64');

console.log('== 2.0 booking calendar ==');
check('a 24h booking spans 1 day', reservationSpanDays({ hours: 24 }) === 1);
check('a 25h booking spans 2 days', reservationSpanDays({ hours: 25 }) === 2);
check('a 48h booking spans 2 days', reservationSpanDays({ hours: 48 }) === 2);
check('reservation dates cover the span', JSON.stringify(reservationDates({ startDate: '2026-12-04', hours: 49 })) === JSON.stringify(['2026-12-04', '2026-12-05', '2026-12-06']));
check('calendar day free agrees with the card at seed (L1: 32)', dayFreeGpus(seedState(), seedListings()[0], '2026-12-04') === 32);
check('calendar blocks a fully-booked day', (() => {
  const s = seedState();
  createReservation(s, 'L10', 4, 24, TODAY, '2026-12-06'); // L10 has 4 free
  return dayFreeGpus(s, s.listings.find((l) => l.id === 'L10'), '2026-12-06') === 0
    && dayFreeGpus(s, s.listings.find((l) => l.id === 'L10'), '2026-12-07') === 4;
})());
check('calendar frees GPUs again after the span ends', (() => {
  const s = seedState();
  createReservation(s, 'L2', 16, 24, TODAY, '2026-12-04');
  return dayFreeGpus(s, s.listings.find((l) => l.id === 'L2'), '2026-12-05') === 16;
})());
check('calendarDays returns 14 days from the start', calendarDays(seedState(), seedListings()[0], '2026-12-04').length === 14);
check('past start date rejected', validateBookingDates(seedState(), seedListings()[0], 1, 24, '2026-12-01', TODAY) !== null);
check('start after window end rejected', validateBookingDates(seedState(), seedListings()[1], 1, 24, '2027-01-16', TODAY) !== null);
check('booking past the window end rejected', validateBookingDates(seedState(), seedListings()[1], 1, 24 * 20, '2027-01-10', TODAY) !== null);
check('booking with enough GPUs on every span day passes', validateBookingDates(seedState(), seedListings()[0], 4, 48, '2026-12-04', TODAY) === null);
check('createReservation with a future start date stores it', (() => {
  const s = seedState();
  const r = createReservation(s, 'L1', 2, 24, TODAY, '2026-12-10').reservation;
  return r && r.startDate === '2026-12-10' && r.paymentStatus === 'none';
})());
check('createReservation rejects a day with too few free GPUs', (() => {
  const s = seedState();
  createReservation(s, 'L10', 4, 24, TODAY, '2026-12-06');
  return createReservation(s, 'L10', 1, 24, TODAY, '2026-12-06').error !== undefined;
})());

console.log('== Dec 4 fix round: calendar day label == booked date ==');
// The old code formatted a UTC-midnight ISO date with toLocaleDateString
// in local time: midnight UTC is 7pm the day before in Toronto, so the
// button labelled "Dec 5" actually booked Dec 6. The label is now parsed
// from the ISO string, so it can never drift with the runtime timezone.
check('label for 2026-12-06 is "Dec 6"', calendarDayLabel('2026-12-06') === 'Dec 6');
check('label for 2026-12-04 is "Dec 4"', calendarDayLabel('2026-12-04') === 'Dec 4');
check('label for 2027-01-01 is "Jan 1" (month boundary)', calendarDayLabel('2027-01-01') === 'Jan 1');
check('label for 2026-12-31 is "Dec 31"', calendarDayLabel('2026-12-31') === 'Dec 31');
check('first three calendar days: label == booked date', (() => {
  const days = calendarDays(seedState(), seedListings()[0], '2026-12-04', 3);
  return days[0].date === '2026-12-04' && calendarDayLabel(days[0].date) === 'Dec 4'
    && days[1].date === '2026-12-05' && calendarDayLabel(days[1].date) === 'Dec 5'
    && days[2].date === '2026-12-06' && calendarDayLabel(days[2].date) === 'Dec 6';
})());
check('all 14 calendar labels match their dates', (() => {
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const days = calendarDays(seedState(), seedListings()[0], '2026-12-04');
  return days.every((d) => {
    const [, m, day] = d.date.split('-').map(Number);
    return calendarDayLabel(d.date) === `${MONTHS[m - 1]} ${day}`;
  });
})());

console.log('== Dec 4 fix round: ranked offers re-derive from live state ==');
// Pure-logic half: rankJobOffers reads state.listings, so re-ranking after
// a booking/cancel reflects the new availability. (The DOM half — the app
// re-renders #matchResults on booking/cancel/confirm — is covered by the
// headless browser check.)
const jobFix = { modelSizeGb: 70, hours: 24, gpuCount: 4, budgetCents: 25000 };
check('booking NorthStack H100 (4 free) to 0 drops it from the offers', (() => {
  const s = seedState();
  const before = rankJobOffers(s.listings, jobFix, TODAY);
  if (before.offers.length !== 5) return false;
  createReservation(s, 'L10', 4, 24, TODAY);
  const after = rankJobOffers(s.listings, jobFix, TODAY);
  return after.offers.length === 4 && !after.offers.some((o) => o.listing.id === 'L10');
})());
check('cancelling brings the listing back into the offers at 4 free', (() => {
  const s = seedState();
  const r = createReservation(s, 'L10', 4, 24, TODAY).reservation;
  const mid = rankJobOffers(s.listings, jobFix, TODAY);
  transitionReservation(s, r.id, 'cancelled');
  const after = rankJobOffers(s.listings, jobFix, TODAY);
  return mid.offers.length === 4 && after.offers.length === 5
    && after.offers.find((o) => o.listing.id === 'L10').listing.available === 4;
})());
check('NorthStack H100 4x24h at $2.35 totals $225.60', computeTotalCents(4, 24, 235) === 22560);

console.log('== Dec 4 fix round: live tick drift is bounded ==');
// Deterministic LCG so the property test is reproducible.
function lcg(seed) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }
const inBounds = (s) => s.listings.every((l) => l.available >= 0 && l.available <= maxFreeGpus(s, l));
check('1000 random ticks never break the bound (0 <= free <= total - maintenance - held)', (() => {
  const s = seedState();
  const rng = lcg(42);
  if (!inBounds(s)) return false;
  for (let i = 0; i < 1000; i++) { availabilityTick(s, rng); if (!inBounds(s)) return false; }
  return true;
})());
check('ticks interleaved with bookings/cancels never break the bound', (() => {
  const s = seedState();
  const rng = lcg(7);
  const held = [];
  for (let i = 0; i < 300; i++) {
    availabilityTick(s, rng);
    if (i % 10 === 0) { const r = createReservation(s, 'L5', 1, 1, TODAY); if (r.reservation) held.push(r.reservation.id); }
    if (i % 25 === 0 && held.length) transitionReservation(s, held.shift(), 'cancelled');
    if (!inBounds(s)) return false;
  }
  return true;
})());
check('a +1 tick drifts the visible count up (L5 8 -> 9) but never past the ceiling', (() => {
  const s = seedState();
  const l5 = s.listings.find((l) => l.id === 'L5');
  const c = availabilityTick(s, seqRng([0.45, 0.9])); // picks L5 (index 4), direction up
  return c && c.direction === 1 && l5.available === 9 && l5.available <= maxFreeGpus(s, l5);
})());
check('a -1 tick on a sold-out listing returns null and stays at 0', (() => {
  const s = seedState();
  const l5 = s.listings.find((l) => l.id === 'L5');
  l5.available = 0;
  const c = availabilityTick(s, seqRng([0.45, 0.1])); // picks L5, direction down
  return c === null && l5.available === 0;
})());
check('calendar day-free never exceeds total - maintenance, even after bookings', (() => {
  const s = seedState();
  createReservation(s, 'L10', 4, 24, TODAY, '2026-12-06');
  return s.listings.every((l) => calendarDays(s, l, TODAY).every((d) => d.free >= 0 && d.free <= l.total - (l.maintenance || 0)));
})());

console.log('== 2.0 escrow (prepared, not connected) ==');
check('demo mode refuses a hold with the activation pointer', (() => {
  const s = seedState();
  const r = createReservation(s, 'L1', 1, 24, TODAY).reservation;
  const h = createEscrowHold(s, r.id);
  return h.error !== undefined && h.error.includes('STRIPE-ACTIVATION');
})());
check('escrow machine: hold -> complete -> release', (() => {
  const s = seedState();
  s.paymentsConnected = true;
  const r = createReservation(s, 'L1', 2, 24, TODAY).reservation;
  const hold = createEscrowHold(s, r.id);
  if (!hold.ok || r.paymentStatus !== 'held') return false;
  if (createEscrowHold(s, r.id).ok) return false; // no double hold
  if (releaseEscrow(s, r.id).ok) return false; // cannot release before completion
  transitionReservation(s, r.id, 'confirmed');
  transitionReservation(s, r.id, 'active');
  transitionReservation(s, r.id, 'completed');
  const rel = releaseEscrow(s, r.id);
  return rel.ok && r.paymentStatus === 'released' && s.escrowLedger.length === 2
    && s.escrowLedger[1].kind === 'release' && s.escrowLedger[1].amountCents === r.totalCents;
})());
check('escrow machine: hold -> cancel -> refund', (() => {
  const s = seedState();
  s.paymentsConnected = true;
  const r = createReservation(s, 'L5', 1, 10, TODAY).reservation;
  createEscrowHold(s, r.id);
  transitionReservation(s, r.id, 'cancelled');
  const ref = refundEscrow(s, r.id);
  return ref.ok && r.paymentStatus === 'refunded' && s.escrowLedger[1].kind === 'refund';
})());
check('refund on a released hold is refused', (() => {
  const s = seedState();
  s.paymentsConnected = true;
  const r = createReservation(s, 'L1', 1, 24, TODAY).reservation;
  createEscrowHold(s, r.id);
  transitionReservation(s, r.id, 'confirmed');
  transitionReservation(s, r.id, 'active');
  transitionReservation(s, r.id, 'completed');
  releaseEscrow(s, r.id);
  return refundEscrow(s, r.id).error !== undefined;
})());
check('hold on an unknown reservation is refused', createEscrowHold(seedState(), 'R9999').error !== undefined);

console.log('== 2.0 data layer & migration ==');
check('memory store loads the seed (10 listings, 5 providers)', (() => {
  const store = createStore(createMemoryAdapter());
  const st = store.load();
  return st.listings.length === 10 && st.providers.length === 5 && st.escrowLedger.length === 0;
})());
check('memory store round-trips a reservation', (() => {
  const adapter = createMemoryAdapter();
  const store = createStore(adapter);
  const st = store.load();
  createReservation(st, 'L2', 2, 10, TODAY);
  store.save();
  const store2 = createStore(adapter);
  const st2 = store2.load();
  return st2.reservations.length === 1 && st2.reservations[0].id === 'R0001';
})());
check('store reset restores the exact seed', (() => {
  const store = createStore(createMemoryAdapter());
  const st = store.load();
  createReservation(st, 'L1', 4, 24, TODAY);
  const fresh = store.reset();
  return fresh.reservations.length === 0 && fresh.listings[0].available === 32 && fresh.providers.length === 5;
})());
check('v1 state migrates in place (keeps reservations, adds providers)', (() => {
  const v1 = { listings: seedListings().map(({ maintenance, ...l }) => l), reservations: [{ id: 'R0001', listingId: 'L1', provider: 'Equinix', datacentre: 'TR1', region: 'Toronto Downtown', gpu: 'H100 80GB', gpus: 2, hours: 24, priceCents: 240, totalCents: 11520, status: 'pending', createdAt: '2026-12-04T10:00:00.000Z', startedAt: null }], seq: 2 };
  const m = migrateState(v1);
  return m.reservations.length === 1 && m.reservations[0].paymentStatus === 'none'
    && m.reservations[0].startDate === '2026-12-04' && m.providers.length === 5
    && m.listings[0].maintenance === 0 && m.paymentsConnected === false;
})());
check('migration never carries paymentsConnected over', migrateState({ listings: seedListings(), reservations: [], seq: 1, paymentsConnected: true }).paymentsConnected === false);
check('migrateState(null) reseeds', migrateState(null).listings.length === 10);
check('migrateState({}) reseeds', migrateState({}).listings.length === 10);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
