// ComputeGrid — AI Compute Marketplace (browser UI). Imports pure logic from lib.js.
import {
  STORAGE_KEY, MY_PROVIDER, MAX_BOOKING_HOURS, GPU_TYPES, REGIONS,
  seedState, computeTotalCents, formatMoney, formatPerGpuHour,
  isBookable, isWindowOpen, filterListings, sortListings, validateBooking,
  createReservation, transitionReservation, myListings, incomingReservations,
  setListingPaused, setListingPrice, usageProgress, usageLabel, totals, demoFrames,
} from './lib.js';

const $ = (s) => document.querySelector(s);
const todayIso = () => new Date().toISOString().slice(0, 10);

// --- state ---------------------------------------------------------------
let state = load();
function load() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) { const s = JSON.parse(raw); if (s.listings && s.reservations) return s; }
  } catch { /* corrupted state -> reseed */ }
  const s = seedState();
  localStorage.setItem(STORAGE_KEY, JSON.stringify(s));
  return s;
}
function save() { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); }

// --- toast -----------------------------------------------------------------
let toastTimer = null;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 2600);
}

// --- stepper (3 steps, swipe + buttons) ------------------------------------
const STEPS = [
  { art: '🔍', kicker: 'Step 1 · Find capacity', title: 'Find capacity', text: 'Spare GPUs from local data centres — H100, A100, L40S and more, priced per GPU-hour.' },
  { art: '⚡', kicker: 'Step 2 · Book it', title: 'Book it', text: 'Pick your GPUs and hours. Reserve in seconds — no payment in v1, the provider confirms.' },
  { art: '📈', kicker: 'Step 3 · Track usage', title: 'Track usage', text: 'Watch reservations move pending → confirmed → active, with live usage and spend.' },
];
let stepIdx = 0;
function renderSteps() {
  $('#stepsTrack').style.transform = `translateX(-${stepIdx * 100}%)`;
  document.querySelectorAll('.dot').forEach((d, i) => d.classList.toggle('on', i === stepIdx));
  $('#prevStep').disabled = stepIdx === 0;
  $('#nextStep').textContent = stepIdx === 2 ? 'Browse GPUs ↓' : 'Next →';
}
function goStep(i) {
  stepIdx = Math.max(0, Math.min(2, i));
  renderSteps();
  if (stepIdx === 2) { /* last step CTA scrolls to listings */ }
}
$('#prevStep').addEventListener('click', () => goStep(stepIdx - 1));
$('#nextStep').addEventListener('click', () => {
  if (stepIdx === 2) { $('#findView').scrollIntoView({ behavior: 'smooth' }); switchTab('find'); }
  else goStep(stepIdx + 1);
});
document.querySelectorAll('.dot').forEach((d) => d.addEventListener('click', () => goStep(+d.dataset.i)));
// swipe
let touchX = null;
const stepper = $('#stepper');
stepper.addEventListener('touchstart', (e) => { touchX = e.touches[0].clientX; }, { passive: true });
stepper.addEventListener('touchend', (e) => {
  if (touchX == null) return;
  const dx = e.changedTouches[0].clientX - touchX;
  if (Math.abs(dx) > 40) goStep(stepIdx + (dx < 0 ? 1 : -1));
  touchX = null;
}, { passive: true });

// --- how-it-works demo strip ----------------------------------------------
// Frames are computed from the live catalogue on every rotation (demoFrames
// in lib.js), so the example total and free-GPU count always agree with the
// listings. The strip is labelled EXAMPLE in the markup; no frame uses a
// real-looking reservation id.
let demoIdx = 0;
function renderDemo() {
  const frames = demoFrames(state.listings);
  const d = frames[demoIdx % frames.length];
  $('#demoScreen').innerHTML = d.lines.map(([ic, text, w]) =>
    `<div class="demo-line"><span class="ic">${ic}</span><span>${text}</span><span class="bar"><i style="--w:${w}%"></i></span></div>`).join('');
  $('#demoCaption').textContent = d.caption;
  demoIdx = (demoIdx + 1) % frames.length;
}
renderDemo();
setInterval(renderDemo, 3600);

// --- tabs --------------------------------------------------------------------
function switchTab(name) {
  document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('on', t.dataset.tab === name));
  $('#findView').style.display = name === 'find' ? '' : 'none';
  $('#bookingsView').style.display = name === 'bookings' ? '' : 'none';
  $('#providerView').style.display = name === 'provider' ? '' : 'none';
  if (name === 'bookings') renderBookings();
  if (name === 'provider') renderProvider();
}
document.querySelectorAll('.tab').forEach((t) => t.addEventListener('click', () => switchTab(t.dataset.tab)));

// --- find / browse ------------------------------------------------------------
const filters = { query: '', gpu: '', region: '', maxPriceCents: null, minAvailable: null, onlyOpen: false, sort: 'price-asc' };
function buildGpuChips() {
  $('#gpuChips').innerHTML = [''].concat(GPU_TYPES).map((g) =>
    `<button class="chip${filters.gpu === g ? ' on' : ''}" data-gpu="${g}">${g === '' ? 'All GPUs' : g}</button>`).join('');
  document.querySelectorAll('#gpuChips .chip').forEach((c) => c.addEventListener('click', () => {
    filters.gpu = c.dataset.gpu; buildGpuChips(); renderListings();
  }));
}
function renderListings() {
  const today = todayIso();
  let list = filterListings(state.listings, filters, today);
  list = sortListings(list, filters.sort);
  $('#resultsCount').textContent = `${list.length} listing${list.length === 1 ? '' : 's'} · ${list.reduce((s, l) => s + l.available, 0)} GPUs free right now`;
  const el = $('#listings');
  if (!list.length) {
    el.innerHTML = `<div class="empty"><span class="big">🔍</span>No capacity matches those filters.<br>Try widening the price or GPU type.</div>`;
    return;
  }
  el.innerHTML = list.map((l) => {
    const open = isBookable(l, today);
    return `<article class="card" data-id="${l.id}">
      <div class="card-head">
        <div><div class="gpu">${l.gpu}</div>
        <div class="meta"><b>${l.provider} · ${l.datacentre}</b> — ${l.region}</div></div>
        <div class="price">${formatPerGpuHour(l.priceCents)}<small>per GPU-hr</small></div>
      </div>
      <div class="pill-row">
        <span class="pill ${l.available > 0 ? 'green' : 'red'}">${l.available} of ${l.total} free</span>
        <span class="pill">${l.vramGb} GB VRAM</span>
        <span class="pill">${l.interconnect}</span>
        <span class="pill">★ ${l.rating.toFixed(1)}</span>
        ${l.paused ? '<span class="pill amber">Paused</span>' : ''}
        ${!isWindowOpen(l, today) ? '<span class="pill red">Window closed</span>' : ''}
      </div>
      <div class="card-foot">
        <span class="uptime">Uptime ${l.uptimePct}% · till ${l.windowEnd}</span>
        <button class="btn small" data-reserve="${l.id}" ${open ? '' : 'disabled'}>${open ? 'Reserve' : 'Unavailable'}</button>
      </div>
    </article>`;
  }).join('');
  el.querySelectorAll('[data-reserve]').forEach((b) => b.addEventListener('click', (e) => {
    e.stopPropagation(); openBooking(b.dataset.reserve);
  }));
  el.querySelectorAll('.card').forEach((c) => c.addEventListener('click', () => openBooking(c.dataset.id)));
}
$('#searchInput').addEventListener('input', (e) => { filters.query = e.target.value; renderListings(); });
$('#regionSelect').addEventListener('change', (e) => { filters.region = e.target.value; renderListings(); });
$('#priceSelect').addEventListener('change', (e) => { filters.maxPriceCents = e.target.value ? +e.target.value : null; renderListings(); });
$('#minGpus').addEventListener('change', (e) => { filters.minAvailable = e.target.value ? +e.target.value : null; renderListings(); });
$('#sortSelect').addEventListener('change', (e) => { filters.sort = e.target.value; renderListings(); });

// --- booking sheet -------------------------------------------------------------
let booking = null; // { listingId, gpus, hours }
function openBooking(listingId) {
  const l = state.listings.find((x) => x.id === listingId);
  if (!l) return;
  booking = { listingId, gpus: 1, hours: 24 };
  renderBookingSheet(l);
  $('#sheetBackdrop').classList.add('open');
  $('#bookingSheet').classList.add('open');
}
function closeBooking() {
  $('#sheetBackdrop').classList.remove('open');
  $('#bookingSheet').classList.remove('open');
  booking = null;
}
function renderBookingSheet(l) {
  const today = todayIso();
  const err = validateBooking(l, booking.gpus, booking.hours, today);
  const total = err ? null : computeTotalCents(booking.gpus, booking.hours, l.priceCents);
  $('#sheetBody').innerHTML = `
    <button class="sheet-close" id="sheetClose" aria-label="Close">×</button>
    <h2>${l.gpu}</h2>
    <div class="meta"><b>${l.provider} · ${l.datacentre}</b> — ${l.region}<br>${l.available} of ${l.total} GPUs free · uptime ${l.uptimePct}% · ★ ${l.rating.toFixed(1)}</div>
    <div class="spec-grid">
      <div class="spec"><span>VRAM</span><b>${l.vramGb} GB</b></div>
      <div class="spec"><span>Interconnect</span><b>${l.interconnect}</b></div>
      <div class="spec"><span>Storage</span><b>${l.storageTb} TB NVMe</b></div>
      <div class="spec"><span>Network</span><b>${l.networkGbps} Gbps</b></div>
      <div class="spec"><span>Available</span><b>${l.windowStart} → ${l.windowEnd}</b></div>
      <div class="spec"><span>Rate</span><b>${formatPerGpuHour(l.priceCents)}</b></div>
    </div>
    <div class="stepper-row"><label>GPUs</label><div class="stepper-ctl">
      <button id="gpuMinus" aria-label="Fewer GPUs">−</button><b>${booking.gpus}</b><button id="gpuPlus" aria-label="More GPUs">+</button>
    </div></div>
    <div class="stepper-row"><label>Hours</label><div class="stepper-ctl">
      <button id="hrMinus" aria-label="Fewer hours">−</button><b>${booking.hours}h</b><button id="hrPlus" aria-label="More hours">+</button>
    </div></div>
    <div class="total-box"><span>Total · ${booking.gpus} GPU${booking.gpus > 1 ? 's' : ''} × ${booking.hours}h × ${formatPerGpuHour(l.priceCents)}</span><b>${total != null ? formatMoney(total) : '—'}</b></div>
    <div class="error">${err || ''}</div>
    <p class="fineprint">Demo booking — this sends a reservation request to the provider. No payment is taken in v1; the provider confirms it in their dashboard.</p>
    <button class="btn wide" id="confirmReserve" ${err ? 'disabled' : ''}>Reserve capacity</button>`;
  $('#sheetClose').addEventListener('click', closeBooking);
  $('#gpuMinus').addEventListener('click', () => { booking.gpus = Math.max(1, booking.gpus - 1); renderBookingSheet(l); });
  $('#gpuPlus').addEventListener('click', () => { booking.gpus = Math.min(l.available, booking.gpus + 1); renderBookingSheet(l); });
  $('#hrMinus').addEventListener('click', () => { booking.hours = Math.max(1, booking.hours - 1); renderBookingSheet(l); });
  $('#hrPlus').addEventListener('click', () => { booking.hours = Math.min(MAX_BOOKING_HOURS, booking.hours + 1); renderBookingSheet(l); });
  $('#confirmReserve').addEventListener('click', () => {
    const res = createReservation(state, l.id, booking.gpus, booking.hours, todayIso());
    if (res.error) { toast(res.error); return; }
    save(); closeBooking(); renderListings(); renderBookingsBadge();
    toast(`Reserved ${res.reservation.gpus} × ${res.reservation.gpu} — ${res.reservation.id} pending`);
    switchTab('bookings');
  });
}
$('#sheetBackdrop').addEventListener('click', closeBooking);

// --- bookings -------------------------------------------------------------------
function renderBookingsBadge() {
  const open = state.reservations.filter((r) => ['pending', 'confirmed', 'active'].includes(r.status)).length;
  $('#bookingsBadge').textContent = open || '';
  $('#bookingsBadge').style.display = open ? '' : 'none';
}
function renderBookings() {
  const el = $('#bookingsList');
  const now = Date.now();
  if (!state.reservations.length) {
    el.innerHTML = `<div class="empty"><span class="big">📭</span>No reservations yet.<br>Find capacity above and reserve your first GPUs.</div>`;
    return;
  }
  el.innerHTML = state.reservations.map((r) => {
    const pct = usageProgress(r, now) * 100;
    const actions = [];
    if (r.status === 'pending' || r.status === 'confirmed') actions.push(`<button class="btn danger small" data-cancel="${r.id}">Cancel</button>`);
    if (r.status === 'active') actions.push(`<span class="uptime">${usageLabel(r, now)}</span>`);
    return `<article class="card">
      <div class="card-head">
        <div><div class="gpu">${r.gpu} · ${r.gpus} GPU${r.gpus > 1 ? 's' : ''}</div>
        <div class="meta"><b>${r.provider} · ${r.datacentre}</b> — ${r.region}<br>${r.id} · ${r.hours}h · booked ${new Date(r.createdAt).toLocaleDateString()}</div></div>
        <span class="status ${r.status}">${r.status}</span>
      </div>
      ${r.status === 'active' ? `<div class="progress"><i style="width:${pct}%"></i></div>` : ''}
      <div class="res-total">Total ${formatMoney(r.totalCents)} <span class="uptime">(${formatPerGpuHour(r.priceCents)})</span></div>
      ${actions.length ? `<div class="res-actions">${actions.join('')}</div>` : ''}
    </article>`;
  }).join('');
  el.querySelectorAll('[data-cancel]').forEach((b) => b.addEventListener('click', () => {
    const res = transitionReservation(state, b.dataset.cancel, 'cancelled');
    if (res.error) { toast(res.error); return; }
    save(); renderBookings(); renderBookingsBadge(); renderListings(); toast('Reservation cancelled — GPUs released');
  }));
}

// --- provider dashboard ----------------------------------------------------------
function renderProvider() {
  const t = totals(state);
  $('#provStats').innerHTML = `
    <div class="stat"><b>${myListings(state).length}</b><span>my listings</span></div>
    <div class="stat"><b>${t.totalGpusAvailable}</b><span>GPUs free (all)</span></div>
    <div class="stat"><b>${formatMoney(t.committedCents)}</b><span>committed</span></div>`;
  const mine = myListings(state);
  $('#myListings').innerHTML = mine.map((l) => `
    <article class="card">
      <div class="card-head">
        <div><div class="gpu">${l.gpu}</div><div class="meta"><b>${l.datacentre}</b> — ${l.region} · ${l.available} of ${l.total} free</div></div>
        <div class="price">${formatPerGpuHour(l.priceCents)}<small>per GPU-hr</small></div>
      </div>
      <div class="pill-row">
        <span class="pill ${l.paused ? 'amber' : 'green'}">${l.paused ? 'Paused' : 'Live'}</span>
        <span class="pill">uptime ${l.uptimePct}%</span>
      </div>
      <div class="price-edit">
        <label for="price-${l.id}">$</label>
        <input id="price-${l.id}" type="number" min="0.05" max="20" step="0.05" value="${(l.priceCents / 100).toFixed(2)}">
        <span class="uptime">/GPU-hr</span>
        <button class="btn ghost small" data-setprice="${l.id}">Set price</button>
        <button class="btn ghost small" data-pause="${l.id}">${l.paused ? 'Resume' : 'Pause'}</button>
      </div>
    </article>`).join('');
  document.querySelectorAll('[data-pause]').forEach((b) => b.addEventListener('click', () => {
    const l = state.listings.find((x) => x.id === b.dataset.pause);
    const res = setListingPaused(state, l.id, !l.paused);
    if (res.error) { toast(res.error); return; }
    save(); renderProvider(); renderListings(); toast(l.paused ? 'Listing paused' : 'Listing live again');
  }));
  document.querySelectorAll('[data-setprice]').forEach((b) => b.addEventListener('click', () => {
    const input = $('#price-' + b.dataset.setprice);
    const cents = Math.round(parseFloat(input.value) * 100);
    const res = setListingPrice(state, b.dataset.setprice, cents);
    if (res.error) { toast(res.error); return; }
    save(); renderProvider(); renderListings(); toast('Price updated to ' + formatPerGpuHour(cents));
  }));
  const incoming = incomingReservations(state);
  $('#incomingList').innerHTML = incoming.length ? incoming.map((r) => {
    const acts = [];
    if (r.status === 'pending') acts.push(`<button class="btn small" data-confirm="${r.id}">Confirm</button><button class="btn danger small" data-decline="${r.id}">Decline</button>`);
    if (r.status === 'confirmed') acts.push(`<button class="btn small" data-start="${r.id}">Start usage</button>`);
    if (r.status === 'active') acts.push(`<button class="btn small" data-complete="${r.id}">Mark complete</button>`);
    return `<article class="card">
      <div class="card-head">
        <div><div class="gpu">${r.gpu} · ${r.gpus} GPU${r.gpus > 1 ? 's' : ''}</div>
        <div class="meta">${r.id} · <b>${r.provider}</b> · ${r.datacentre} — ${r.region}<br>${r.hours}h · ${new Date(r.createdAt).toLocaleDateString()}</div></div>
        <span class="status ${r.status}">${r.status}</span>
      </div>
      <div class="res-total">${formatMoney(r.totalCents)}</div>
      ${acts.length ? `<div class="res-actions">${acts.join('')}</div>` : ''}
    </article>`;
  }).join('') : `<div class="empty"><span class="big">📥</span>No reservations on any listing yet.</div>`;
  const bind = (attr, to, msg) => document.querySelectorAll(`[${attr}]`).forEach((b) => b.addEventListener('click', () => {
    const res = transitionReservation(state, b.dataset[attr.replace('data-', '')], to);
    if (res.error) { toast(res.error); return; }
    save(); renderProvider(); renderBookingsBadge(); toast(msg);
  }));
  bind('data-confirm', 'confirmed', 'Reservation confirmed');
  bind('data-decline', 'cancelled', 'Reservation declined — GPUs released');
  bind('data-start', 'active', 'Usage started');
  bind('data-complete', 'completed', 'Reservation completed');
}

// --- reset -----------------------------------------------------------------------
// Two-tap in-app confirm (no native confirm()): automated and embedded
// browsers auto-dismiss native dialogs, which silently cancelled the reset
// and left reservations, badge and listing changes in place.
let resetArmed = false;
let resetArmTimer = null;
$('#resetDemo').addEventListener('click', () => {
  const btn = $('#resetDemo');
  if (!resetArmed) {
    resetArmed = true;
    btn.textContent = 'Tap again to reset';
    btn.classList.add('armed');
    clearTimeout(resetArmTimer);
    resetArmTimer = setTimeout(() => {
      resetArmed = false;
      btn.textContent = 'Reset demo';
      btn.classList.remove('armed');
    }, 4000);
    return;
  }
  clearTimeout(resetArmTimer);
  resetArmed = false;
  btn.textContent = 'Reset demo';
  btn.classList.remove('armed');
  state = seedState();
  save();
  // Restore the pristine view too: clear filters so the seed catalogue shows.
  Object.assign(filters, { query: '', gpu: '', region: '', maxPriceCents: null, minAvailable: null, onlyOpen: false, sort: 'price-asc' });
  $('#searchInput').value = '';
  $('#regionSelect').value = '';
  $('#priceSelect').value = '';
  $('#minGpus').value = '';
  $('#sortSelect').value = 'price-asc';
  buildGpuChips();
  renderListings();
  renderBookingsBadge();
  switchTab('find');
  toast('Demo reset');
});

// --- init -------------------------------------------------------------------------
buildGpuChips();
renderSteps();
renderListings();
renderBookingsBadge();
setInterval(() => { if ($('#bookingsView').style.display !== 'none') renderBookings(); }, 5000);
