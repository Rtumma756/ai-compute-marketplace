// ai-compute-marketplace — pure logic (no DOM, no storage).
// Shared by the browser app (app.js) and the node regression suite (tests/regression.mjs).
// Money is integer cents everywhere so pricing math is exact.

export const STORAGE_KEY = 'acm_state_v1';
export const MY_PROVIDER = 'NorthStack Compute';
export const MAX_BOOKING_HOURS = 720; // 30 days

export const GPU_TYPES = ['H100 80GB', 'H200', 'A100 80GB', 'A100 40GB', 'L40S', 'RTX 4090', 'A10'];
export const REGIONS = ['Toronto Downtown', 'North York', 'Mississauga', 'Scarborough', 'Markham', 'Vaughan'];

export function seedListings() {
  return [
    { id: 'L1', provider: 'Equinix', datacentre: 'TR1', region: 'Toronto Downtown', gpu: 'H100 80GB', vramGb: 80, total: 64, available: 32, priceCents: 240, uptimePct: 99.98, interconnect: 'NVLink', storageTb: 4, networkGbps: 400, rating: 4.9, windowStart: '2026-12-04', windowEnd: '2027-01-31', paused: false },
    { id: 'L2', provider: 'Cologix', datacentre: 'TOR-1', region: 'North York', gpu: 'H100 80GB', vramGb: 80, total: 16, available: 16, priceCents: 225, uptimePct: 99.95, interconnect: 'NVLink', storageTb: 2, networkGbps: 200, rating: 4.8, windowStart: '2026-12-04', windowEnd: '2027-01-15', paused: false },
    { id: 'L3', provider: 'eStruxture', datacentre: 'TOR-2', region: 'Mississauga', gpu: 'A100 80GB', vramGb: 80, total: 48, available: 24, priceCents: 155, uptimePct: 99.9, interconnect: 'NVLink', storageTb: 2, networkGbps: 200, rating: 4.7, windowStart: '2026-12-04', windowEnd: '2027-02-28', paused: false },
    { id: 'L4', provider: 'Flexential', datacentre: 'VAU-1', region: 'Vaughan', gpu: 'L40S', vramGb: 48, total: 40, available: 40, priceCents: 95, uptimePct: 99.9, interconnect: 'PCIe', storageTb: 2, networkGbps: 100, rating: 4.8, windowStart: '2026-12-04', windowEnd: '2027-01-31', paused: false },
    { id: 'L5', provider: MY_PROVIDER, datacentre: 'SCA-1', region: 'Scarborough', gpu: 'RTX 4090', vramGb: 24, total: 12, available: 8, priceCents: 55, uptimePct: 99.8, interconnect: 'PCIe', storageTb: 1, networkGbps: 25, rating: 4.6, windowStart: '2026-12-04', windowEnd: '2027-01-31', paused: false },
    { id: 'L6', provider: 'Equinix', datacentre: 'TR1', region: 'Toronto Downtown', gpu: 'H200', vramGb: 141, total: 8, available: 8, priceCents: 310, uptimePct: 99.99, interconnect: 'NVLink', storageTb: 4, networkGbps: 400, rating: 5.0, windowStart: '2026-12-04', windowEnd: '2027-01-20', paused: false },
    { id: 'L7', provider: 'Cologix', datacentre: 'TOR-1', region: 'North York', gpu: 'A10', vramGb: 24, total: 32, available: 20, priceCents: 45, uptimePct: 99.9, interconnect: 'PCIe', storageTb: 1, networkGbps: 25, rating: 4.5, windowStart: '2026-12-04', windowEnd: '2027-03-31', paused: false },
    { id: 'L8', provider: MY_PROVIDER, datacentre: 'MRK-1', region: 'Markham', gpu: 'L40S', vramGb: 48, total: 24, available: 16, priceCents: 90, uptimePct: 99.9, interconnect: 'PCIe', storageTb: 2, networkGbps: 100, rating: 4.7, windowStart: '2026-12-04', windowEnd: '2027-02-15', paused: false },
    { id: 'L9', provider: 'Flexential', datacentre: 'MIS-1', region: 'Mississauga', gpu: 'A100 40GB', vramGb: 40, total: 16, available: 12, priceCents: 120, uptimePct: 99.85, interconnect: 'PCIe', storageTb: 2, networkGbps: 100, rating: 4.6, windowStart: '2026-12-04', windowEnd: '2027-01-31', paused: false },
    { id: 'L10', provider: MY_PROVIDER, datacentre: 'TR1', region: 'Toronto Downtown', gpu: 'H100 80GB', vramGb: 80, total: 8, available: 4, priceCents: 235, uptimePct: 99.95, interconnect: 'NVLink', storageTb: 2, networkGbps: 200, rating: 4.8, windowStart: '2026-12-04', windowEnd: '2027-01-31', paused: false },
  ];
}

export function seedState() {
  return { listings: seedListings(), reservations: [], seq: 1 };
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
export function createReservation(state, listingId, gpus, hours, todayIso) {
  const listing = state.listings.find((l) => l.id === listingId);
  const error = validateBooking(listing, gpus, hours, todayIso);
  if (error) return { error };
  const totalCents = computeTotalCents(gpus, hours, listing.priceCents);
  const reservation = {
    id: 'R' + String(state.seq).padStart(4, '0'),
    listingId, provider: listing.provider, datacentre: listing.datacentre,
    region: listing.region, gpu: listing.gpu,
    gpus, hours, priceCents: listing.priceCents, totalCents,
    status: 'pending', createdAt: new Date().toISOString(), startedAt: null,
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

export function totals(state) {
  const active = state.reservations.filter((r) => ['pending', 'confirmed', 'active'].includes(r.status));
  return {
    openReservations: active.length,
    committedCents: active.reduce((s, r) => s + r.totalCents, 0),
    totalGpusListed: state.listings.reduce((s, l) => s + l.total, 0),
    totalGpusAvailable: state.listings.reduce((s, l) => s + (l.paused ? 0 : l.available), 0),
  };
}
