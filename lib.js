// ai-compute-marketplace — pure logic (no DOM, no storage).
// Shared by the browser app (app.js) and the node regression suite (tests/regression.mjs).
// Money is integer cents everywhere so pricing math is exact.

export const STORAGE_KEY = 'acm_state_v1';
export const MY_PROVIDER = 'NorthStack Compute';
export const MAX_BOOKING_HOURS = 720; // 30 days

export const GPU_TYPES = ['H100 80GB', 'H200', 'A100 80GB', 'A100 40GB', 'L40S', 'RTX 4090', 'A10'];
export const REGIONS = ['Toronto Downtown', 'North York', 'Mississauga', 'Scarborough', 'Markham', 'Vaughan'];

export function seedListings() {
  // maintenance = GPUs down for maintenance (total = available + reserved + maintenance).
  // L9 has 2 GPUs in maintenance at seed; everything else is 0.
  return [
    { id: 'L1', provider: 'Equinix', datacentre: 'TR1', region: 'Toronto Downtown', gpu: 'H100 80GB', vramGb: 80, total: 64, available: 32, maintenance: 0, priceCents: 240, uptimePct: 99.98, interconnect: 'NVLink', storageTb: 4, networkGbps: 400, rating: 4.9, windowStart: '2026-12-04', windowEnd: '2027-01-31', paused: false },
    { id: 'L2', provider: 'Cologix', datacentre: 'TOR-1', region: 'North York', gpu: 'H100 80GB', vramGb: 80, total: 16, available: 16, maintenance: 0, priceCents: 225, uptimePct: 99.95, interconnect: 'NVLink', storageTb: 2, networkGbps: 200, rating: 4.8, windowStart: '2026-12-04', windowEnd: '2027-01-15', paused: false },
    { id: 'L3', provider: 'eStruxture', datacentre: 'TOR-2', region: 'Mississauga', gpu: 'A100 80GB', vramGb: 80, total: 48, available: 24, maintenance: 0, priceCents: 155, uptimePct: 99.9, interconnect: 'NVLink', storageTb: 2, networkGbps: 200, rating: 4.7, windowStart: '2026-12-04', windowEnd: '2027-02-28', paused: false },
    { id: 'L4', provider: 'Flexential', datacentre: 'VAU-1', region: 'Vaughan', gpu: 'L40S', vramGb: 48, total: 40, available: 40, maintenance: 0, priceCents: 95, uptimePct: 99.9, interconnect: 'PCIe', storageTb: 2, networkGbps: 100, rating: 4.8, windowStart: '2026-12-04', windowEnd: '2027-01-31', paused: false },
    { id: 'L5', provider: MY_PROVIDER, datacentre: 'SCA-1', region: 'Scarborough', gpu: 'RTX 4090', vramGb: 24, total: 12, available: 8, maintenance: 0, priceCents: 55, uptimePct: 99.8, interconnect: 'PCIe', storageTb: 1, networkGbps: 25, rating: 4.6, windowStart: '2026-12-04', windowEnd: '2027-01-31', paused: false },
    { id: 'L6', provider: 'Equinix', datacentre: 'TR1', region: 'Toronto Downtown', gpu: 'H200', vramGb: 141, total: 8, available: 8, maintenance: 0, priceCents: 310, uptimePct: 99.99, interconnect: 'NVLink', storageTb: 4, networkGbps: 400, rating: 5.0, windowStart: '2026-12-04', windowEnd: '2027-01-20', paused: false },
    { id: 'L7', provider: 'Cologix', datacentre: 'TOR-1', region: 'North York', gpu: 'A10', vramGb: 24, total: 32, available: 20, maintenance: 0, priceCents: 45, uptimePct: 99.9, interconnect: 'PCIe', storageTb: 1, networkGbps: 25, rating: 4.5, windowStart: '2026-12-04', windowEnd: '2027-03-31', paused: false },
    { id: 'L8', provider: MY_PROVIDER, datacentre: 'MRK-1', region: 'Markham', gpu: 'L40S', vramGb: 48, total: 24, available: 16, maintenance: 0, priceCents: 90, uptimePct: 99.9, interconnect: 'PCIe', storageTb: 2, networkGbps: 100, rating: 4.7, windowStart: '2026-12-04', windowEnd: '2027-02-15', paused: false },
    { id: 'L9', provider: 'Flexential', datacentre: 'MIS-1', region: 'Mississauga', gpu: 'A100 40GB', vramGb: 40, total: 16, available: 12, maintenance: 2, priceCents: 120, uptimePct: 99.85, interconnect: 'PCIe', storageTb: 2, networkGbps: 100, rating: 4.6, windowStart: '2026-12-04', windowEnd: '2027-01-31', paused: false },
    { id: 'L10', provider: MY_PROVIDER, datacentre: 'TR1', region: 'Toronto Downtown', gpu: 'H100 80GB', vramGb: 80, total: 8, available: 4, maintenance: 0, priceCents: 235, uptimePct: 99.95, interconnect: 'NVLink', storageTb: 2, networkGbps: 200, rating: 4.8, windowStart: '2026-12-04', windowEnd: '2027-01-31', paused: false },
  ];
}

export function seedState() {
  return {
    listings: seedListings(),
    reservations: [],
    seq: 1,
    providers: seedProviders(),
    escrowLedger: [],
    paymentsConnected: false, // Phase B: stays false until Stripe is activated (docs/STRIPE-ACTIVATION.md)
    lastLiveTick: null,
  };
}

// --- money (integer cents) -------------------------------------------------

export function computeTotalCents(gpus, hours, priceCents) {
  return gpus * hours * priceCents;
}

export function formatMoney(cents) {
  return '$' + (cents / 100).toFixed(2);
}

export function formatPerGpuHour(priceCents) {
  return '$' + (priceCents / 100).toFixed(2) + '/GPU-hr';
}

// --- availability ----------------------------------------------------------

export function isWindowOpen(listing, todayIso) {
  return listing.windowStart <= todayIso && todayIso <= listing.windowEnd;
}

export function isBookable(listing, todayIso) {
  return !listing.paused && listing.available > 0 && isWindowOpen(listing, todayIso);
}

// --- filtering / sorting ---------------------------------------------------

export function filterListings(listings, f, todayIso) {
  const q = (f.query || '').trim().toLowerCase();
  return listings.filter((l) => {
    if (f.hidePaused && l.paused) return false;
    if (f.gpu && l.gpu !== f.gpu) return false;
    if (f.region && l.region !== f.region) return false;
    if (f.maxPriceCents != null && l.priceCents > f.maxPriceCents) return false;
    if (f.minAvailable != null && l.available < f.minAvailable) return false;
    if (f.onlyOpen && !isWindowOpen(l, todayIso)) return false;
    if (q) {
      const hay = `${l.provider} ${l.datacentre} ${l.region} ${l.gpu}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

export function sortListings(listings, sort) {
  const arr = [...listings];
  if (sort === 'price-asc') arr.sort((a, b) => a.priceCents - b.priceCents);
  else if (sort === 'price-desc') arr.sort((a, b) => b.priceCents - a.priceCents);
  else if (sort === 'avail-desc') arr.sort((a, b) => b.available - a.available);
  else if (sort === 'uptime-desc') arr.sort((a, b) => b.uptimePct - a.uptimePct);
  return arr;
}

// --- booking ---------------------------------------------------------------

export function validateBooking(listing, gpus, hours, todayIso) {
  if (!listing) return 'Listing not found.';
  if (listing.paused) return 'This listing is paused by the provider.';
  if (!Number.isInteger(gpus) || gpus < 1) return 'Pick at least 1 GPU.';
  if (gpus > listing.available) return `Only ${listing.available} GPU${listing.available === 1 ? '' : 's'} left on this listing.`;
  if (!Number.isInteger(hours) || hours < 1) return 'Pick at least 1 hour.';
  if (hours > MAX_BOOKING_HOURS) return `Max booking is ${MAX_BOOKING_HOURS} hours (30 days).`;
  if (!isWindowOpen(listing, todayIso)) return 'This listing is outside its availability window.';
  return null;
}

// Creates a reservation and decrements availability. Returns { reservation } or { error }.
// startDate defaults to today. A reservation holds its GPUs from the moment it is
// created (available drops immediately), and the calendar blocks the same GPUs on
// every day of the booking span, so a future booking cannot be double-sold.
export function createReservation(state, listingId, gpus, hours, todayIso, startDate) {
  const listing = state.listings.find((l) => l.id === listingId);
  const error = validateBooking(listing, gpus, hours, todayIso);
  if (error) return { error };
  const start = startDate || todayIso;
  const dateError = validateBookingDates(state, listing, gpus, hours, start, todayIso);
  if (dateError) return { error: dateError };
  const totalCents = computeTotalCents(gpus, hours, listing.priceCents);
  const reservation = {
    id: 'R' + String(state.seq).padStart(4, '0'),
    listingId, provider: listing.provider, datacentre: listing.datacentre,
    region: listing.region, gpu: listing.gpu,
    gpus, hours, priceCents: listing.priceCents, totalCents,
    status: 'pending', createdAt: new Date().toISOString(), startedAt: null,
    startDate: start, paymentStatus: 'none', // escrow: none | held | released | refunded
  };
  state.seq += 1;
  listing.available -= gpus;
  state.reservations.unshift(reservation);
  return { reservation };
}

// Status transitions. Returns { ok: true } or { error }.
export function transitionReservation(state, reservationId, to) {
  const r = state.reservations.find((x) => x.id === reservationId);
  if (!r) return { error: 'Reservation not found.' };
  const allowed = {
    pending: ['confirmed', 'cancelled'],
    confirmed: ['active', 'cancelled'],
    active: ['completed'],
    completed: [],
    cancelled: [],
  };
  if (!allowed[r.status].includes(to)) return { error: `Cannot move ${r.status} → ${to}.` };
  r.status = to;
  if (to === 'active') r.startedAt = new Date().toISOString();
  if (to === 'cancelled') {
    // Release the GPUs back to the listing.
    const listing = state.listings.find((l) => l.id === r.listingId);
    if (listing) listing.available = Math.min(listing.total, listing.available + r.gpus);
  }
  return { ok: true };
}

// --- provider ---------------------------------------------------------------

export function myListings(state) {
  return state.listings.filter((l) => l.provider === MY_PROVIDER);
}

export function reservationsForMyListings(state) {
  const mine = new Set(myListings(state).map((l) => l.id));
  return state.reservations.filter((r) => mine.has(r.listingId));
}

// Demo mode: the user plays every provider, so the Provider tab's inbox
// covers reservations on ANY listing. Scoping it to my own listings meant
// a booking on another provider's capacity could never be confirmed or
// started anywhere in the app.
export function incomingReservations(state) {
  return state.reservations;
}

export function setListingPaused(state, listingId, paused) {
  const l = state.listings.find((x) => x.id === listingId);
  if (!l) return { error: 'Listing not found.' };
  if (l.provider !== MY_PROVIDER) return { error: 'Only your own listings can be paused.' };
  l.paused = paused;
  return { ok: true };
}

export function setListingPrice(state, listingId, priceCents) {
  const l = state.listings.find((x) => x.id === listingId);
  if (!l) return { error: 'Listing not found.' };
  if (l.provider !== MY_PROVIDER) return { error: 'Only your own listings can be repriced.' };
  if (!Number.isInteger(priceCents) || priceCents < 5 || priceCents > 2000) {
    return { error: 'Price must be $0.05–$20.00 per GPU-hour.' };
  }
  l.priceCents = priceCents;
  return { ok: true };
}

// --- usage ------------------------------------------------------------------

export function usageProgress(reservation, nowMs) {
  if (reservation.status !== 'active' || !reservation.startedAt) return 0;
  const elapsedH = (nowMs - new Date(reservation.startedAt).getTime()) / 3_600_000;
  return Math.max(0, Math.min(1, elapsedH / reservation.hours));
}

// Elapsed usage for an active reservation, in seconds (0 unless active).
export function usageElapsedSeconds(reservation, nowMs) {
  if (reservation.status !== 'active' || !reservation.startedAt) return 0;
  return Math.max(0, (nowMs - new Date(reservation.startedAt).getTime()) / 1000);
}

// Human elapsed label: "30s", "1 min", "2h 15m".
export function formatElapsed(seconds) {
  const s = Math.floor(seconds);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} min`;
  return `${Math.floor(m / 60)}h ${m % 60}m`;
}

// One-line usage label for an active reservation, e.g. "0.0% · 30s used of 24h".
// Progress is shown to 1 decimal place so a just-started booking visibly
// advances instead of sitting at a rounded 0% (30s of 24h is 0.03%).
export function usageLabel(reservation, nowMs) {
  const pct = usageProgress(reservation, nowMs) * 100;
  return `${pct.toFixed(1)}% · ${formatElapsed(usageElapsedSeconds(reservation, nowMs))} used of ${reservation.hours}h`;
}

export function totals(state) {
  const active = state.reservations.filter((r) => ['pending', 'confirmed', 'active'].includes(r.status));
  return {
    openReservations: active.length,
    committedCents: active.reduce((s, r) => s + r.totalCents, 0),
    totalGpusListed: state.listings.reduce((s, l) => s + l.total, 0),
    totalGpusAvailable: state.listings.reduce((s, l) => s + (l.paused ? 0 : l.available), 0),
  };
}

// --- how-it-works demo strip (EXAMPLE data, always computed from live state) ---
// Every number in the strip is derived from the listings and reservations
// passed in — never hard-coded — so the example total and free-GPU count
// can never disagree with the catalogue, and the usage frame can never
// disagree with the user's real bookings. The third frame is explicitly
// labelled an example when there is no booking yet, and shows the real
// booking (status + usage) once one exists; it never uses a real-looking
// reservation id (R0001 etc.), so it cannot be mistaken for, or collide
// with, a real reservation.
// ===========================================================================
// ComputeGrid 2.0 — providers & verification, smarter matching, live
// availability, booking calendar, escrow (prepared, not connected), and the
// v1 -> v2 state migration. All pure logic, covered by tests/regression.mjs.
// ===========================================================================

// --- providers & verification ----------------------------------------------
// A provider is "Verified" ONLY when the underlying data supports it:
// a benchmark score exists, a health check has actually run (not pending),
// at least 7 days of uptime history, and at least 5 reviews. Anything
// short of that is labelled "Verification pending" — never faked.
// eStruxture is deliberately unverified at seed (no benchmark, health check
// not yet run) so the pending state is visible in the product, not just in
// a test. Flexential IS verified but health-degraded (one real incident in
// the last 30 days) — verified and healthy are two different things.

// Deterministic 30-day uptime history: base uptime with dips on given days.
function uptimeHistory(base, dips) {
  return Array.from({ length: 30 }, (_, i) => {
    const dip = dips[i] ?? 0;
    return +(base - dip).toFixed(2);
  });
}

export function seedProviders() {
  return [
    {
      name: 'Equinix', benchmarkScore: 98, benchmarkRuns: 12,
      benchmarkNote: 'MLPerf Inference v4.1 · ResNet-50 + Llama-2-70B',
      healthStatus: 'healthy', healthCheckedAt: '2026-12-04T08:00:00Z',
      healthNote: 'All 4 health checks passed (GPU, NVLink, storage, network)',
      uptimeHistory: uptimeHistory(100, { 6: 0.4, 17: 0.2 }),
      rating: 4.9, reviewCount: 48,
      reviews: [
        { author: 'Priya N.', rating: 5, date: '2026-11-28', text: 'Booked 8×H100 for a weekend fine-tune. GPUs were exactly as listed, NVLink at full speed.' },
        { author: 'Marcus T.', rating: 5, date: '2026-11-12', text: 'Third booking here. Confirmation came in under an hour every time.' },
      ],
    },
    {
      name: 'Cologix', benchmarkScore: 96, benchmarkRuns: 9,
      benchmarkNote: 'MLPerf Inference v4.1 · ResNet-50 + Llama-2-70B',
      healthStatus: 'healthy', healthCheckedAt: '2026-12-04T08:00:00Z',
      healthNote: 'All 4 health checks passed (GPU, NVLink, storage, network)',
      uptimeHistory: uptimeHistory(100, { 3: 0.3, 11: 0.5, 22: 0.2 }),
      rating: 4.8, reviewCount: 36,
      reviews: [
        { author: 'Aisha K.', rating: 5, date: '2026-11-30', text: 'Cheapest H100 in Toronto and it actually was available. No surprises on the invoice.' },
        { author: 'Devon R.', rating: 4, date: '2026-11-05', text: 'Solid capacity, one slow reply from the provider on a Sunday.' },
      ],
    },
    {
      name: 'eStruxture', benchmarkScore: null, benchmarkRuns: 0,
      benchmarkNote: null,
      healthStatus: 'pending', healthCheckedAt: null,
      healthNote: 'Health check scheduled — not run yet',
      uptimeHistory: uptimeHistory(99.9, { 9: 0.6 }),
      rating: 4.7, reviewCount: 22,
      reviews: [
        { author: 'Sam W.', rating: 5, date: '2026-11-20', text: 'A100s ran a full 2-week training job without a hiccup.' },
        { author: 'Lena M.', rating: 4, date: '2026-10-29', text: 'Good value. Would like to see benchmark results published.' },
      ],
    },
    {
      name: 'Flexential', benchmarkScore: 94, benchmarkRuns: 7,
      benchmarkNote: 'MLPerf Inference v4.1 · ResNet-50',
      healthStatus: 'degraded', healthCheckedAt: '2026-12-04T08:00:00Z',
      healthNote: '1 incident in the last 30 days (Nov 19, network flap, 42 min)',
      uptimeHistory: uptimeHistory(100, { 15: 2.9, 4: 0.3 }),
      rating: 4.8, reviewCount: 31,
      reviews: [
        { author: 'Jordan P.', rating: 5, date: '2026-11-25', text: 'L40S pool is deep — got 16 GPUs same-day for inference.' },
        { author: 'Fatima S.', rating: 4, date: '2026-11-19', text: 'Brief network blip mid-job, provider flagged it before I noticed.' },
      ],
    },
    {
      name: MY_PROVIDER, benchmarkScore: 91, benchmarkRuns: 5,
      benchmarkNote: 'MLPerf Inference v4.1 · ResNet-50',
      healthStatus: 'healthy', healthCheckedAt: '2026-12-04T08:00:00Z',
      healthNote: 'All 4 health checks passed (GPU, PCIe, storage, network)',
      uptimeHistory: uptimeHistory(100, { 8: 0.5, 21: 0.4 }),
      rating: 4.6, reviewCount: 17,
      reviews: [
        { author: 'Chris B.', rating: 5, date: '2026-11-27', text: 'RTX 4090s are a bargain for small fine-tunes. Easy booking.' },
        { author: 'Noor A.', rating: 4, date: '2026-11-08', text: 'Good for budget jobs. 25 Gbps network is the bottleneck for big checkpoints.' },
      ],
    },
  ];
}

export function getProvider(state, name) {
  return (state.providers || []).find((p) => p.name === name) || null;
}

// The verification rule. Change the data and the badge follows — the badge
// is never set by hand.
export function isProviderVerified(p) {
  if (!p) return false;
  return p.benchmarkScore != null
    && p.healthStatus !== 'pending'
    && Array.isArray(p.uptimeHistory) && p.uptimeHistory.length >= 7
    && (p.reviewCount || 0) >= 5;
}

export function verificationLabel(p) {
  if (isProviderVerified(p)) return 'Verified';
  if (!p) return 'Unknown provider';
  if (p.benchmarkScore == null) return 'Verification pending — no benchmark yet';
  if (p.healthStatus === 'pending') return 'Verification pending — health check not run';
  return 'Verification pending';
}

export function uptime30d(p) {
  if (!p || !Array.isArray(p.uptimeHistory) || !p.uptimeHistory.length) return null;
  const avg = p.uptimeHistory.reduce((s, v) => s + v, 0) / p.uptimeHistory.length;
  return +avg.toFixed(2);
}

// --- smarter matching ------------------------------------------------------
// "Find compute for my job": rank every listing against a job spec with an
// explainable score. Weights: price 45, VRAM fit 20, provider rating 15,
// interconnect speed 10, uptime 10. Every part is 0-100 and shown to the
// user, so the ranking can be checked by hand. Ties break by lower total,
// then higher rating.
// A listing is only eligible if it can actually run the job: bookable, at
// least gpuCount free, and per-GPU VRAM >= model size (no cross-GPU model
// sharding is modelled — stated in the UI).

export const MODEL_PRESETS = [
  { name: 'Custom', sizeGb: 70 },
  { name: 'Llama 3 8B', sizeGb: 16 },
  { name: 'Mistral 7B', sizeGb: 14 },
  { name: 'Qwen 2.5 32B', sizeGb: 65 },
  { name: 'Llama 3 70B', sizeGb: 140 },
  { name: 'DeepSeek-V2 67B', sizeGb: 134 },
];

const MATCH_WEIGHTS = { price: 45, fit: 20, rating: 15, speed: 10, uptime: 10 };

function scorePrice(totalCents, budgetCents) {
  if (!budgetCents || budgetCents <= 0) return 100;
  if (totalCents > budgetCents) return 0;
  return Math.round(100 - 50 * (totalCents / budgetCents));
}

function scoreFit(vramGb, modelSizeGb) {
  if (!modelSizeGb || modelSizeGb <= 0) return 100;
  const ratio = vramGb / modelSizeGb;
  if (ratio < 1) return 0;
  if (ratio >= 2) return 100;
  return Math.round(60 + 40 * (ratio - 1));
}

function scoreSpeed(listing) {
  return listing.interconnect === 'NVLink' ? 100 : 60;
}

function scoreUptime(listing) {
  return Math.max(0, Math.min(100, Math.round(((listing.uptimePct - 99.5) / 0.49) * 100)));
}

export function rankJobOffers(listings, job, todayIso) {
  const modelSize = job.modelSizeGb || 0;
  const hours = job.hours || 0;
  const gpuCount = job.gpuCount || 1;
  const budgetCents = job.budgetCents || 0;
  const offers = [];
  let excluded = 0;
  const excludedReasons = { vram: 0, stock: 0, window: 0, type: 0 };
  for (const l of listings) {
    if (job.gpuType && l.gpu !== job.gpuType) { excluded++; excludedReasons.type++; continue; }
    if (!isBookable(l, todayIso)) {
      excluded++;
      if (l.paused) excludedReasons.window++;
      else if (l.available < gpuCount) excludedReasons.stock++;
      else excludedReasons.window++;
      continue;
    }
    if (l.available < gpuCount) { excluded++; excludedReasons.stock++; continue; }
    if (modelSize > 0 && l.vramGb < modelSize) { excluded++; excludedReasons.vram++; continue; }
    const totalCents = computeTotalCents(gpuCount, hours, l.priceCents);
    const parts = {
      price: scorePrice(totalCents, budgetCents),
      fit: scoreFit(l.vramGb, modelSize),
      rating: Math.round((l.rating / 5) * 100),
      speed: scoreSpeed(l),
      uptime: scoreUptime(l),
    };
    const score = Math.round(
      (MATCH_WEIGHTS.price * parts.price
        + MATCH_WEIGHTS.fit * parts.fit
        + MATCH_WEIGHTS.rating * parts.rating
        + MATCH_WEIGHTS.speed * parts.speed
        + MATCH_WEIGHTS.uptime * parts.uptime) / 100,
    );
    const reasons = [];
    const overBudgetCents = budgetCents > 0 ? Math.max(0, totalCents - budgetCents) : 0;
    if (overBudgetCents > 0) reasons.push(`Over budget by ${formatMoney(overBudgetCents)}`);
    else if (budgetCents > 0 && totalCents <= budgetCents / 2) reasons.push(`Great price — ${formatMoney(totalCents)}, well under your ${formatMoney(budgetCents)} budget`);
    else if (budgetCents > 0) reasons.push(`Fits your ${formatMoney(budgetCents)} budget — ${formatMoney(totalCents)} total`);
    if (modelSize > 0) {
      const ratio = l.vramGb / modelSize;
      if (ratio >= 2) reasons.push(`Plenty of VRAM headroom (${l.vramGb} GB vs ${modelSize} GB needed)`);
      else if (ratio < 1.25) reasons.push(`Tight VRAM fit (${l.vramGb} GB for a ${modelSize} GB model)`);
    }
    if (l.interconnect === 'NVLink') reasons.push('NVLink — fast multi-GPU');
    reasons.push(`${l.rating.toFixed(1)}★ provider · ${l.uptimePct}% uptime`);
    offers.push({ listing: l, totalCents, score, parts, reasons, overBudgetCents });
  }
  offers.sort((a, b) => (b.score - a.score) || (a.totalCents - b.totalCents) || (b.listing.rating - a.listing.rating));
  return { offers, excluded, excludedReasons };
}

// --- live availability (simulated) -----------------------------------------
// The "live" counts are a demo simulation: every tick one GPU on one
// listing is taken by, or released back from, outside demand. The UI must
// label this as simulated until a real backend exists — see the footer and
// the results-count line.
//
// DRIFT IS BY DESIGN, AND BOUNDED: a tick moves exactly one GPU between
// "free" and "held by outside demand", so the visible count drifts ±1 per
// tick (e.g. RTX 4090 8 → 9 of 12 free with no bookings at all). The bound
// is:
//   0 ≤ available ≤ total − maintenance − GPUs held by live reservations
// The +1 branch can only climb back to maxFreeGpus() — never above what
// the listing actually has — and the −1 branch only ever takes a free GPU,
// so a tick can never release a GPU held by a real reservation, and
// available can never go below 0. The regression suite runs thousands of
// random ticks interleaved with bookings and cancels and asserts the bound
// holds after every single tick.

export function bookedGpus(state, listingId) {
  return state.reservations
    .filter((r) => r.listingId === listingId && ['pending', 'confirmed', 'active'].includes(r.status))
    .reduce((s, r) => s + r.gpus, 0);
}

export function maxFreeGpus(state, listing) {
  return Math.max(0, listing.total - (listing.maintenance || 0) - bookedGpus(state, listing.id));
}

// One tick. rng is injected so tests are deterministic (defaults to Math.random).
// Returns the change, or null when no move was possible.
export function availabilityTick(state, rng) {
  const rand = rng || Math.random;
  if (!state.listings.length) return null;
  const idx = Math.floor(rand() * state.listings.length);
  const l = state.listings[idx];
  const dir = rand() < 0.5 ? -1 : 1;
  if (dir < 0 && l.available > 0) l.available -= 1;
  else if (dir > 0 && l.available < maxFreeGpus(state, l)) l.available += 1;
  else return null;
  state.lastLiveTick = new Date().toISOString();
  return { listingId: l.id, available: l.available, direction: dir };
}

export function gpuStatusLine(listing, state) {
  const reserved = listing.total - (listing.maintenance || 0) - listing.available;
  const parts = [`${listing.available} free`];
  if (reserved > 0) parts.push(`${reserved} reserved`);
  if ((listing.maintenance || 0) > 0) parts.push(`${listing.maintenance} in maintenance`);
  return parts.join(' · ') + ` of ${listing.total}`;
}

// --- booking calendar -------------------------------------------------------
// A reservation covers ceil(hours / 24) days starting on startDate. The
// calendar shows, for each of the next 14 days, how many GPUs are free on
// that listing after subtracting GPUs held by overlapping reservations.
// A day is blocked when fewer than the GPUs being booked are free on it.

export function reservationSpanDays(r) {
  return Math.max(1, Math.ceil(r.hours / 24));
}

export function reservationDates(r) {
  const days = [];
  const d = new Date(`${r.startDate}T00:00:00Z`);
  for (let i = 0; i < reservationSpanDays(r); i++) {
    days.push(d.toISOString().slice(0, 10));
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return days;
}

export function dayFreeGpus(state, listing, dateIso) {
  // Free on a day = the live right-now count, plus back the GPUs of
  // reservations that do NOT overlap that day (their span has ended, or
  // has not started yet — they free up again outside their span). A
  // reservation holds its GPUs from the moment it is created, so
  // `available` already reflects every live reservation; this keeps the
  // calendar and the listing card in agreement (both say 32 for L1 at
  // seed, not 64). One honest wrinkle: between booking time and a future
  // start date the GPUs are held, so a pre-start day can read up to the
  // held amount high — the `available` check in validateBooking still
  // blocks any booking that would actually over-sell.
  const notOverlapping = state.reservations
    .filter((r) => r.listingId === listing.id
      && ['pending', 'confirmed', 'active'].includes(r.status)
      && !reservationDates(r).includes(dateIso))
    .reduce((s, r) => s + r.gpus, 0);
  return Math.max(0, listing.available + notOverlapping);
}

// Calendar day label, e.g. "Dec 6" for 2026-12-06. Parsed from the ISO
// string, never through Date/toLocaleDateString: formatting a UTC-midnight
// date in the local timezone renders the PREVIOUS day in the Americas
// (midnight UTC is 7pm the day before in Toronto), so the button labelled
// "Dec 5" actually booked Dec 6. The label must equal the booked date.
const MONTH_ABBR = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export function calendarDayLabel(dateIso) {
  const parts = dateIso.split('-');
  const m = Number(parts[1]);
  const d = Number(parts[2]);
  return `${MONTH_ABBR[m - 1]} ${d}`;
}

// Short human date, e.g. "Jan 31, 2027" for 2027-01-31. Parsed from the
// ISO string, never through Date/toLocaleDateString (same trap as
// calendarDayLabel). Used wherever a date sits in a cramped line — the
// listing-card foot and the booking sheet's Available cell — so it wraps
// at word boundaries, never mid-date like "2027-01-" / "31".
export function formatShortDate(dateIso) {
  const parts = dateIso.split('-');
  return `${MONTH_ABBR[Number(parts[1]) - 1]} ${Number(parts[2])}, ${parts[0]}`;
}

// Uptime bar height (px) for a daily uptime value. The 30-day bars live in
// a 34px-tall strip, so the scale maps 96–100% onto 4–30px: a 100% day
// fills the strip without ever overflowing it (the old formula
// (v − 96) × 12 gave 48px for 100% and every bar poked out of the strip
// and overlapped the "Uptime · 30 days" row above it). Values below 96%
// clamp to the 4px floor so a bad day is still visible.
export function uptimeBarHeight(v) {
  return Math.max(4, Math.round(((v - 96) / 4) * 30));
}

export function uptimeMin(history) {
  if (!Array.isArray(history) || !history.length) return null;
  return Math.min(...history);
}

export function calendarDays(state, listing, startIso, n = 14) {
  const out = [];
  const d = new Date(`${startIso}T00:00:00Z`);
  for (let i = 0; i < n; i++) {
    const date = d.toISOString().slice(0, 10);
    out.push({ date, free: dayFreeGpus(state, listing, date) });
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return out;
}

// Date rules for a booking: start must be today or later, inside the
// listing window, and every day of the span must have enough free GPUs.
export function validateBookingDates(state, listing, gpus, hours, startDate, todayIso) {
  if (!listing) return 'Listing not found.';
  if (!startDate) return null;
  if (startDate < todayIso) return 'Start date cannot be in the past.';
  if (startDate > listing.windowEnd) return 'Start date is after this listing closes.';
  const span = Math.max(1, Math.ceil(hours / 24));
  const d = new Date(`${startDate}T00:00:00Z`);
  for (let i = 0; i < span; i++) {
    const date = d.toISOString().slice(0, 10);
    if (date > listing.windowEnd) return `Booking runs past this listing's window (${listing.windowEnd}).`;
    const free = dayFreeGpus(state, listing, date);
    if (free < gpus) return `Only ${free} GPU${free === 1 ? '' : 's'} free on ${date}.`;
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return null;
}

// --- escrow (Phase B — prepared, NOT connected) -----------------------------
// State machine: none -> held -> released | refunded. A hold is placed at
// booking (auth), released (captured) when the reservation completes, and
// refunded when it is cancelled before completion. Every transition writes
// to state.escrowLedger so the Provider tab can show the money trail.
// In the demo paymentsConnected is false, so createEscrowHold refuses with
// the activation pointer — no real money ever moves. Tests exercise the
// machine with paymentsConnected: true.

export function createEscrowHold(state, reservationId, opts = {}) {
  const r = state.reservations.find((x) => x.id === reservationId);
  if (!r) return { error: 'Reservation not found.' };
  if (!state.paymentsConnected) {
    return { error: 'Payments are not connected — finish Stripe onboarding to take holds (see docs/STRIPE-ACTIVATION.md).' };
  }
  if (r.paymentStatus !== 'none') return { error: `A hold already exists for this reservation (${r.paymentStatus}).` };
  // opts.paymentIntentId: the Stripe PaymentIntent id (pi_…) once the
  // server hold exists. Recorded on the ledger entry and the reservation
  // so release/refund can target the same intent. Absent in the demo
  // (no Stripe yet) — the entry simply has no paymentIntentId.
  const entry = {
    id: `E${String(state.escrowLedger.length + 1).padStart(4, '0')}`,
    reservationId, kind: 'hold', amountCents: r.totalCents, status: 'held',
    createdAt: new Date().toISOString(), note: 'Hold placed at booking — released on completion.',
    ...(opts.paymentIntentId ? { paymentIntentId: opts.paymentIntentId } : {}),
  };
  state.escrowLedger.push(entry);
  r.paymentStatus = 'held';
  if (opts.paymentIntentId) r.paymentIntentId = opts.paymentIntentId;
  return { ok: true, entry };
}

export function releaseEscrow(state, reservationId) {
  const r = state.reservations.find((x) => x.id === reservationId);
  if (!r) return { error: 'Reservation not found.' };
  if (r.paymentStatus !== 'held') return { error: `Nothing to release — payment status is ${r.paymentStatus}.` };
  if (r.status !== 'completed') return { error: 'Release only on completion — this reservation is still ' + r.status + '.' };
  const entry = {
    id: `E${String(state.escrowLedger.length + 1).padStart(4, '0')}`,
    reservationId, kind: 'release', amountCents: r.totalCents, status: 'released',
    createdAt: new Date().toISOString(), note: 'Hold released to the provider on completion.',
  };
  state.escrowLedger.push(entry);
  r.paymentStatus = 'released';
  return { ok: true, entry };
}

export function refundEscrow(state, reservationId) {
  const r = state.reservations.find((x) => x.id === reservationId);
  if (!r) return { error: 'Reservation not found.' };
  if (r.paymentStatus !== 'held') return { error: `Nothing to refund — payment status is ${r.paymentStatus}.` };
  if (r.status !== 'cancelled') return { error: 'Refund only on cancellation — this reservation is ' + r.status + '.' };
  const entry = {
    id: `E${String(state.escrowLedger.length + 1).padStart(4, '0')}`,
    reservationId, kind: 'refund', amountCents: r.totalCents, status: 'refunded',
    createdAt: new Date().toISOString(), note: 'Hold refunded to the buyer on cancellation.',
  };
  state.escrowLedger.push(entry);
  r.paymentStatus = 'refunded';
  return { ok: true, entry };
}

// --- v1 -> v2 state migration -----------------------------------------------
// Old localStorage (v1) has no providers, escrowLedger, paymentsConnected,
// lastLiveTick, maintenance, startDate or paymentStatus. Migrate in place so
// an existing demo keeps its reservations; anything unrecognised reseeds.
export function migrateState(raw) {
  const seed = seedState();
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.listings)) return seed;
  return {
    ...seed,
    ...raw,
    listings: raw.listings.map((l) => ({ maintenance: 0, ...l })),
    reservations: (raw.reservations || []).map((r) => ({
      startDate: r.startDate || (typeof r.createdAt === 'string' ? r.createdAt.slice(0, 10) : '2026-12-04'),
      paymentStatus: r.paymentStatus || 'none',
      ...r,
    })),
    providers: Array.isArray(raw.providers) && raw.providers.length ? raw.providers : seed.providers,
    escrowLedger: Array.isArray(raw.escrowLedger) ? raw.escrowLedger : [],
    paymentsConnected: false, // never carried over from storage — activation is explicit
    lastLiveTick: raw.lastLiveTick || null,
  };
}

export function demoFrames(listings, reservations = [], nowMs = Date.now()) {
  const h100 = listings.filter((l) => l.gpu === 'H100 80GB' && l.priceCents <= 250);
  const pool = h100.length ? h100 : listings;
  const cheapest = pool.reduce((a, b) => (a.priceCents <= b.priceCents ? a : b));
  const free = h100.reduce((s, l) => s + l.available, 0);
  const total = computeTotalCents(4, 24, cheapest.priceCents);
  // Frame 3 is live-derived, never a hard-coded showcase number: the old
  // "Usage 62% · 15 of 24 hrs used" was a literal that kept showing 62%
  // even next to a real active booking sitting at 0.0%. With a live
  // booking it shows that booking's real status and usage (same
  // usageLabel as the My bookings tab); with none it shows the example
  // booking at the computed catalogue price. No reservation id appears
  // here — the strip never uses a real-looking id, example or not.
  const live = (reservations || []).find((r) => r.status === 'active')
    || (reservations || [])[0];
  let frame3;
  if (live && live.status === 'active') {
    const pct = Math.round(usageProgress(live, nowMs) * 100);
    frame3 = {
      lines: [
        ['📈', `${live.gpu} · ${live.gpus} GPU${live.gpus > 1 ? 's' : ''} · ${live.hours}h — active`, pct],
        ['⏱️', usageLabel(live, nowMs), pct],
      ],
      caption: '3 · Track usage — your live booking, right now',
    };
  } else if (live) {
    frame3 = {
      lines: [
        ['📈', `${live.gpu} · ${live.gpus} GPU${live.gpus > 1 ? 's' : ''} · ${live.hours}h — ${live.status}`, 0],
        ['💲', `Total ${formatMoney(live.totalCents)} · ${formatPerGpuHour(live.priceCents)}`, 100],
      ],
      caption: '3 · Track usage — your latest booking',
    };
  } else {
    frame3 = {
      lines: [
        ['📈', `Example booking — 4 × ${cheapest.gpu} · 24h · ${formatMoney(total)}`, 100],
        ['⏱️', 'No bookings yet — reserve above to track usage here', 0],
      ],
      caption: '3 · Track usage — example booking, live price',
    };
  }
  return [
    { lines: [['🔍', 'Search: H100 · Toronto · under $2.50', 72], ['✅', `${h100.length} listings match — ${free} GPUs free`, 100]], caption: '1 · Find capacity — filter by GPU, region and price' },
    { lines: [['⚡', 'Reserve 4 × H100 · 24 hrs', 55], ['💲', `Total ${formatMoney(total)} — request sent`, 100]], caption: '2 · Book it — exact price before you reserve' },
    frame3,
  ];
}
