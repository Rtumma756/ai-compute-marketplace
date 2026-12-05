// ComputeGrid — AI Compute Marketplace (browser UI). Imports pure logic from lib.js.
// State lives behind the data layer (store.js): the app never touches
// localStorage directly, so swapping in the Supabase adapter later is a
// config change (see docs/DATA-LAYER.md).
import {
  MY_PROVIDER, MAX_BOOKING_HOURS, GPU_TYPES, REGIONS,
  computeTotalCents, formatMoney, formatPerGpuHour,
  isBookable, isWindowOpen, filterListings, sortListings, validateBooking,
  createReservation, transitionReservation, myListings, incomingReservations,
  setListingPaused, setListingPrice, usageProgress, usageLabel, totals, demoFrames,
  getProvider, isProviderVerified, verificationLabel, uptime30d,
  rankJobOffers, availabilityTick, gpuStatusLine,
  calendarDays, calendarDayLabel, validateBookingDates, formatShortDate,
  uptimeBarHeight, uptimeMin,
  createEscrowHold, releaseEscrow, refundEscrow,
} from './lib.js';
import { createAppStore } from './store.js';

const $ = (s) => document.querySelector(s);
const todayIso = () => new Date().toISOString().slice(0, 10);

// --- state ---------------------------------------------------------------
// Boot is async: /api/config decides the adapter — Supabase when the keys
// are set in Vercel, localStorage otherwise (see store.js createAppStore).
// Top-level await is fine in this module script. With no backend
// configured the config fetch fails fast and the app runs exactly as
// before: same seed, same flows, no errors.
const store = await createAppStore();
let state = await store.load();
if (store.fallback) toast('Backend unreachable — running on this device only.');
function save() { store.save(); }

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
// --- stepper swipe — unified Pointer Events (mouse + touch) -----------------
// The old touchstart/touchend handlers were touch-only: a mouse drag did
// nothing and selected the heading text instead. Pointer Events cover
// touch, pen and mouse with one path; real touch input fires pointer
// events too, so no separate touch handlers are needed (keeping both
// would double-navigate). Same pattern as CRM/HCM (Dec 4): a gesture is
// tracked only when it starts inside the stepper; drags starting on a
// text field, dropdown or other input never navigate.
let swipeX = 0, swipeY = 0, swipeActive = false, swipeMoved = false, swipeId = null;
let pdX = 0, pdY = 0, pdTime = 0; // last pointerdown point — drag-end click filter
function swipeExcluded(el) {
  return !!(el && el.closest && el.closest('input, textarea, select'));
}
document.addEventListener('pointerdown', (e) => {
  pdX = e.clientX; pdY = e.clientY; pdTime = Date.now();
  if (swipeActive || swipeExcluded(e.target)) return;
  if (!(e.target.closest && e.target.closest('#stepper'))) return;
  swipeActive = true; swipeMoved = false; swipeId = e.pointerId; swipeX = e.clientX; swipeY = e.clientY;
});
document.addEventListener('pointermove', (e) => {
  if (!swipeActive || e.pointerId !== swipeId) return;
  if (Math.abs(e.clientX - swipeX) > 12) {
    swipeMoved = true;
    document.body.style.userSelect = 'none'; // stop a mouse drag selecting text
  }
});
function endSwipe(e, cancelled) {
  if (!swipeActive || (e.pointerId !== undefined && e.pointerId !== swipeId)) return;
  const dx = e.clientX - swipeX;
  const dy = e.clientY - swipeY;
  swipeActive = false; swipeId = null;
  document.body.style.userSelect = '';
  if (cancelled || !swipeMoved) return;
  if (Math.abs(dx) < Math.abs(dy) * 1.5) return; // mostly vertical: a scroll, not a swipe
  if (Math.abs(dx) < 60) return;
  goStep(stepIdx + (dx < 0 ? 1 : -1));
}
document.addEventListener('pointerup', (e) => endSwipe(e, false));
document.addEventListener('pointercancel', (e) => endSwipe(e, true));
// A drag ends with a click at the release point — ignore it. A real tap has
// its click at (nearly) the pointerdown point, so it always passes.
// Positional, not time-based: no flag that a later tap could trip over.
document.addEventListener('click', (e) => {
  if (Date.now() - pdTime < 1000 && Math.hypot(e.clientX - pdX, e.clientY - pdY) > 30) {
    e.stopPropagation(); e.preventDefault();
  }
}, true);

// --- how-it-works demo strip ----------------------------------------------
// Frames are computed from the live catalogue on every rotation (demoFrames
// in lib.js), so the example total and free-GPU count always agree with the
// listings. The strip is labelled EXAMPLE in the markup; no frame uses a
// real-looking reservation id.
let demoIdx = 0;
function renderDemo() {
  const frames = demoFrames(state.listings, state.reservations, Date.now());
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
    const p = getProvider(state, l.provider);
    const verified = isProviderVerified(p);
    const health = p ? p.healthStatus : 'pending';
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
        ${l.maintenance ? `<span class="pill amber">${l.maintenance} in maintenance</span>` : ''}
        <span class="pill ${verified ? 'green' : 'amber'}">${verified ? '✓ Verified' : '⏳ Verification pending'}</span>
        <span class="pill"><span class="health-dot ${health}">●</span> ${health === 'healthy' ? 'Healthy' : health === 'degraded' ? 'Degraded' : 'Check pending'}</span>
        ${p && p.benchmarkScore != null ? `<span class="pill">Bench ${p.benchmarkScore}</span>` : ''}
        ${l.paused ? '<span class="pill amber">Paused</span>' : ''}
        ${!isWindowOpen(l, today) ? '<span class="pill red">Window closed</span>' : ''}
      </div>
      <div class="card-foot">
        <span class="uptime">uptime ${l.uptimePct}% · till ${formatShortDate(l.windowEnd)}</span>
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

// --- smarter matching: "Find compute for my job" ---------------------------
// Ranked offers with a transparent, explainable score (see lib.js
// rankJobOffers). A listing only ranks if it can actually run the job:
// bookable, enough GPUs free, and per-GPU VRAM >= model size.
$('#jobModel').addEventListener('change', (e) => {
  if (e.target.value) $('#jobSize').value = e.target.value;
});
$('#jobSize').addEventListener('input', () => { $('#jobModel').value = ''; });
let lastJob = null;
function readJob() {
  return {
    modelSizeGb: Math.max(1, parseInt($('#jobSize').value, 10) || 1),
    gpuCount: Math.max(1, parseInt($('#jobGpus').value, 10) || 1),
    hours: Math.max(1, parseInt($('#jobHours').value, 10) || 1),
    budgetCents: Math.max(0, Math.round((parseFloat($('#jobBudget').value) || 0) * 100)),
    gpuType: $('#jobGpu').value,
  };
}
function renderMatchResults(result, job) {
  const el = $('#matchResults');
  const { offers, excluded, excludedReasons } = result;
  const head = `<div class="match-head">${offers.length} ranked offer${offers.length === 1 ? '' : 's'} for a ${job.modelSizeGb} GB model · ${job.gpuCount} GPU${job.gpuCount > 1 ? 's' : ''} · ${job.hours}h · budget ${formatMoney(job.budgetCents)}</div>`;
  const excl = excluded > 0
    ? `<div class="fineprint">${excluded} listing${excluded === 1 ? '' : 's'} can't run this job: ${[
      excludedReasons.vram ? `${excludedReasons.vram} VRAM too small` : '',
      excludedReasons.stock ? `${excludedReasons.stock} not enough GPUs free` : '',
      excludedReasons.window ? `${excludedReasons.window} paused or outside window` : '',
      excludedReasons.type ? `${excludedReasons.type} wrong GPU type` : '',
    ].filter(Boolean).join(' · ')}.</div>` : '';
  if (!offers.length) {
    el.innerHTML = head + excl + `<div class="empty"><span class="big">🎯</span>No listing can run this job as specified.<br>Try a smaller model, fewer GPUs, or a longer window.</div>`;
    return;
  }
  el.innerHTML = head + excl + offers.map((o, i) => {
    const l = o.listing;
    const over = o.overBudgetCents > 0;
    return `<article class="card match-card" data-rank="${i + 1}">
      <div class="card-head">
        <div><div class="gpu">#${i + 1} · ${l.gpu}</div>
        <div class="meta"><b>${l.provider} · ${l.datacentre}</b> — ${l.region}</div></div>
        <div class="price">${formatMoney(o.totalCents)}<small>${job.gpuCount} × ${job.hours}h total</small></div>
      </div>
      <div class="score-row"><span>Match score</span><div class="score-bar"><i style="width:${o.score}%"></i></div><b>${o.score}/100</b></div>
      <div class="score-parts">${['price', 'fit', 'rating', 'speed', 'uptime'].map((k) =>
        `<span>${k} ${o.parts[k]}</span>`).join('')}
      </div>
      <div class="reason-list">${o.reasons.map((r) => `<span>• ${r}</span>`).join('')}</div>
      ${over ? `<div class="error">Over budget — this is the best available above your budget.</div>` : ''}
      <div class="card-foot">
        <span class="uptime">${l.available} of ${l.total} free · ${formatPerGpuHour(l.priceCents)}</span>
        <button class="btn small" data-match-reserve="${l.id}">Reserve</button>
      </div>
    </article>`;
  }).join('');
  el.querySelectorAll('[data-match-reserve]').forEach((b) => b.addEventListener('click', () => {
    openBooking(b.dataset.matchReserve, { gpus: job.gpuCount, hours: job.hours });
  }));
}
$('#runMatch').addEventListener('click', () => {
  lastJob = readJob();
  const result = rankJobOffers(state.listings, lastJob, todayIso());
  renderMatchResults(result, lastJob);
});
// Ranked offers are a view over live state: re-derive them whenever a
// booking, cancellation, confirmation, pause or price change moves
// availability. Without this the list went stale — after booking a listing
// to 0 free it kept showing "4 of 8 free" until the user re-ran the match.
function refreshMatchResults() {
  if (!lastJob) return;
  renderMatchResults(rankJobOffers(state.listings, lastJob, todayIso()), lastJob);
}

// --- booking sheet -------------------------------------------------------------
let booking = null; // { listingId, gpus, hours, startDate }
function openBooking(listingId, prefill) {
  const l = state.listings.find((x) => x.id === listingId);
  if (!l) return;
  booking = { listingId, gpus: (prefill && prefill.gpus) || 1, hours: (prefill && prefill.hours) || 24, startDate: todayIso() };
  renderBookingSheet(l);
  $('#sheetBackdrop').classList.add('open');
  $('#bookingSheet').classList.add('open');
}
function closeBooking() {
  $('#sheetBackdrop').classList.remove('open');
  $('#bookingSheet').classList.remove('open');
  booking = null;
}

// Provider verification panel: benchmark, health, 30-day uptime, reviews.
// The badge follows the data (see lib.js isProviderVerified) — never faked.
function verificationPanel(l) {
  const p = getProvider(state, l.provider);
  if (!p) return '';
  const verified = isProviderVerified(p);
  const up30 = uptime30d(p);
  const upMin = uptimeMin(p.uptimeHistory);
  // Bar heights are scaled to the 34px strip (uptimeBarHeight, lib.js):
  // the old (v − 96) × 12 scale made a 100% day 48px tall, so every bar
  // poked out of the strip and overlapped the "Uptime · 30 days" row.
  // The axis row under the bars gives the chart its units and endpoints —
  // 30 daily values are unreadable one by one at 390px, so the low and
  // the 30-day average carry the numbers, with a per-bar title tooltip.
  const bars = p.uptimeHistory.map((v) => {
    const h = uptimeBarHeight(v);
    const cls = v >= 99.9 ? 'ok' : v >= 99 ? 'warn' : 'bad';
    return `<i class="${cls}" style="height:${h}px" title="${v}%"></i>`;
  }).join('');
  return `<div class="verif-panel">
    <div class="verif-head"><b>${p.name}</b><span class="pill ${verified ? 'green' : 'amber'}">${verified ? '✓ Verified provider' : '⏳ ' + verificationLabel(p)}</span></div>
    <div class="verif-row"><span>Benchmark</span><b>${p.benchmarkScore != null ? `${p.benchmarkScore}/100 · ${p.benchmarkRuns} runs` : 'Not benchmarked yet'}</b></div>
    ${p.benchmarkNote ? `<div class="verif-note">${p.benchmarkNote}</div>` : ''}
    <div class="verif-row"><span>Health check</span><b><span class="health-dot ${p.healthStatus}">●</span> ${p.healthStatus === 'healthy' ? 'Healthy' : p.healthStatus === 'degraded' ? 'Degraded' : 'Pending'}</b></div>
    <div class="verif-note">${p.healthNote}</div>
    <div class="verif-row"><span>Uptime · 30 days</span><b>${up30 != null ? up30 + '%' : '—'}</b></div>
    <div class="uptime-bars">${bars}</div>
    <div class="uptime-axis"><span>30 days ago</span><span>low ${upMin != null ? upMin + '%' : '—'} · avg ${up30 != null ? up30 + '%' : '—'}</span><span>today</span></div>
    <div class="verif-row"><span>Reviews</span><b>★ ${p.rating.toFixed(1)} · ${p.reviewCount} reviews</b></div>
    ${p.reviews.slice(0, 2).map((r) => `<div class="review">“${r.text}” <span>— ${r.author}, ${'★'.repeat(r.rating)}</span></div>`).join('')}
  </div>`;
}

// Booking calendar: next 14 days with free GPUs per day. Days with fewer
// free GPUs than the booking needs are blocked. Tap a day to set the start.
function calendarPanel(l) {
  const days = calendarDays(state, l, todayIso(), 14);
  return `<div class="cal-wrap">
    <div class="cal-title">Availability calendar — next 14 days <span class="fineprint">free GPUs per day</span></div>
    <div class="cal-grid">${days.map((d) => {
      const blocked = d.free < booking.gpus;
      const sel = d.date === booking.startDate;
      const label = calendarDayLabel(d.date); // parsed from the ISO date — never via local time (see lib.js)
      return `<button class="cal-day${sel ? ' sel' : ''}${blocked ? ' blocked' : ''}" data-date="${d.date}" ${blocked ? 'disabled' : ''} title="${d.date} — ${d.free} free"><span>${label}</span><b>${d.free}</b></button>`;
    }).join('')}</div>
    <div class="fineprint">Existing reservations block these days. Your booking covers ${Math.max(1, Math.ceil(booking.hours / 24))} day${Math.max(1, Math.ceil(booking.hours / 24)) === 1 ? '' : 's'} from the start date.</div>
  </div>`;
}

function renderBookingSheet(l) {
  const today = todayIso();
  const err = validateBooking(l, booking.gpus, booking.hours, today)
    || validateBookingDates(state, l, booking.gpus, booking.hours, booking.startDate, today);
  const total = err ? null : computeTotalCents(booking.gpus, booking.hours, l.priceCents);
  $('#sheetBody').innerHTML = `
    <button class="sheet-close" id="sheetClose" aria-label="Close">×</button>
    <h2>${l.gpu}</h2>
    <div class="meta"><b>${l.provider} · ${l.datacentre}</b> — ${l.region}<br>${gpuStatusLine(l, state)} · uptime ${l.uptimePct}% · ★ ${l.rating.toFixed(1)}</div>
    ${verificationPanel(l)}
    <div class="spec-grid">
      <div class="spec"><span>VRAM</span><b>${l.vramGb} GB</b></div>
      <div class="spec"><span>Interconnect</span><b>${l.interconnect}</b></div>
      <div class="spec"><span>Storage</span><b>${l.storageTb} TB NVMe</b></div>
      <div class="spec"><span>Network</span><b>${l.networkGbps} Gbps</b></div>
      <div class="spec"><span>Available</span><b>${formatShortDate(l.windowStart)} → ${formatShortDate(l.windowEnd)}</b></div>
      <div class="spec"><span>Rate</span><b>${formatPerGpuHour(l.priceCents)}</b></div>
    </div>
    <div class="stepper-row"><label>GPUs</label><div class="stepper-ctl">
      <button id="gpuMinus" aria-label="Fewer GPUs">−</button><b>${booking.gpus}</b><button id="gpuPlus" aria-label="More GPUs">+</button>
    </div></div>
    <div class="stepper-row"><label>Hours</label><div class="stepper-ctl">
      <button id="hrMinus" aria-label="Fewer hours">−</button><b>${booking.hours}h</b><button id="hrPlus" aria-label="More hours">+</button>
    </div></div>
    <div class="stepper-row"><label>Start date</label><input type="date" id="startDate" value="${booking.startDate}" min="${today}" max="${l.windowEnd}"></div>
    ${calendarPanel(l)}
    <div class="total-box"><span>Total · ${booking.gpus} GPU${booking.gpus > 1 ? 's' : ''} × ${booking.hours}h × ${formatPerGpuHour(l.priceCents)}</span><b>${total != null ? formatMoney(total) : '—'}</b></div>
    <div class="error">${err || ''}</div>
    <div class="escrow-note"><b>Payment — not connected (demo).</b><br>When Stripe is connected, a hold of ${total != null ? formatMoney(total) : '—'} will be placed at booking, released to the provider on completion, or refunded if you cancel. No money moves today.</div>
    <p class="fineprint">Demo booking — this sends a reservation request to the provider. The provider confirms it in their dashboard.</p>
    <button class="btn wide" id="confirmReserve" ${err ? 'disabled' : ''}>Reserve capacity</button>`;
  $('#sheetClose').addEventListener('click', closeBooking);
  $('#gpuMinus').addEventListener('click', () => { booking.gpus = Math.max(1, booking.gpus - 1); renderBookingSheet(l); });
  $('#gpuPlus').addEventListener('click', () => { booking.gpus = Math.min(l.available, booking.gpus + 1); renderBookingSheet(l); });
  $('#hrMinus').addEventListener('click', () => { booking.hours = Math.max(1, booking.hours - 1); renderBookingSheet(l); });
  $('#hrPlus').addEventListener('click', () => { booking.hours = Math.min(MAX_BOOKING_HOURS, booking.hours + 1); renderBookingSheet(l); });
  $('#startDate').addEventListener('change', (e) => { booking.startDate = e.target.value || todayIso(); renderBookingSheet(l); });
  document.querySelectorAll('.cal-day:not(.blocked)').forEach((b) => b.addEventListener('click', () => {
    booking.startDate = b.dataset.date; renderBookingSheet(l);
  }));
  $('#confirmReserve').addEventListener('click', () => {
    const res = createReservation(state, l.id, booking.gpus, booking.hours, todayIso(), booking.startDate);
    if (res.error) { toast(res.error); return; }
    // Phase B: when Stripe is connected, a hold is placed at booking and a
    // failed hold cancels the reservation ("no hold, no booking"). In the
    // demo paymentsConnected is false, so this path never runs.
    if (state.paymentsConnected) {
      const hold = createEscrowHold(state, res.reservation.id);
      if (hold.error) {
        transitionReservation(state, res.reservation.id, 'cancelled');
        save(); toast(hold.error); return;
      }
    }
    save(); closeBooking(); renderListings(); renderBookingsBadge(); refreshMatchResults();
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
    save(); renderBookings(); renderBookingsBadge(); renderListings(); refreshMatchResults(); toast('Reservation cancelled — GPUs released');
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
    save(); renderProvider(); renderListings(); refreshMatchResults(); toast(l.paused ? 'Listing paused' : 'Listing live again');
  }));
  document.querySelectorAll('[data-setprice]').forEach((b) => b.addEventListener('click', () => {
    const input = $('#price-' + b.dataset.setprice);
    const cents = Math.round(parseFloat(input.value) * 100);
    const res = setListingPrice(state, b.dataset.setprice, cents);
    if (res.error) { toast(res.error); return; }
    save(); renderProvider(); renderListings(); refreshMatchResults(); toast('Price updated to ' + formatPerGpuHour(cents));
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
    save(); renderProvider(); renderBookingsBadge(); refreshMatchResults(); toast(msg);
  }));
  bind('data-confirm', 'confirmed', 'Reservation confirmed');
  bind('data-decline', 'cancelled', 'Reservation declined — GPUs released');
  bind('data-start', 'active', 'Usage started');
  bind('data-complete', 'completed', 'Reservation completed');
  // Phase B: escrow follows the reservation lifecycle. A completed booking
  // releases its hold to the provider; a cancelled one refunds it. In the
  // demo paymentsConnected is false, so paymentStatus is 'none' and these
  // never fire — the state machine is exercised by the regression suite.
  document.querySelectorAll('[data-complete]').forEach((b) => b.addEventListener('click', () => {
    const r = state.reservations.find((x) => x.id === b.dataset.complete);
    if (r && r.paymentStatus === 'held') {
      const rel = releaseEscrow(state, r.id);
      if (rel.ok) { save(); toast('Hold released to the provider'); }
    }
  }));
  document.querySelectorAll('[data-decline]').forEach((b) => b.addEventListener('click', () => {
    const r = state.reservations.find((x) => x.id === b.dataset.decline);
    if (r && r.paymentStatus === 'held') {
      const ref = refundEscrow(state, r.id);
      if (ref.ok) { save(); toast('Hold refunded to the buyer'); }
    }
  }));
  renderProviderVerification();
  renderEscrowSection();
}

// --- provider verification + escrow (Provider tab) ---------------------------
function renderProviderVerification() {
  const el = $('#providerVerification');
  el.innerHTML = state.providers.map((p) => {
    const verified = isProviderVerified(p);
    const up30 = uptime30d(p);
    const n = state.listings.filter((l) => l.provider === p.name).length;
    return `<article class="card">
      <div class="card-head">
        <div><div class="gpu">${p.name}</div>
        <div class="meta">${n} listing${n === 1 ? '' : 's'} · ★ ${p.rating.toFixed(1)} · ${p.reviewCount} reviews</div></div>
        <span class="pill ${verified ? 'green' : 'amber'}">${verified ? '✓ Verified' : '⏳ Pending'}</span>
      </div>
      <div class="verif-row"><span>Benchmark</span><b>${p.benchmarkScore != null ? `${p.benchmarkScore}/100 · ${p.benchmarkRuns} runs` : 'Not benchmarked yet'}</b></div>
      <div class="verif-row"><span>Health</span><b><span class="health-dot ${p.healthStatus}">●</span> ${p.healthStatus === 'healthy' ? 'Healthy' : p.healthStatus === 'degraded' ? 'Degraded' : 'Check pending'}</b></div>
      <div class="verif-note">${p.healthNote}</div>
      <div class="verif-row"><span>Uptime · 30 days</span><b>${up30 != null ? up30 + '%' : '—'}</b></div>
      ${verified ? '' : `<div class="error">${verificationLabel(p)}</div>`}
    </article>`;
  }).join('');
}

function renderEscrowSection() {
  const el = $('#escrowSection');
  if (!state.paymentsConnected) {
    el.innerHTML = `<div class="escrow-note"><b>Payments are not connected.</b><br>No money moves in this demo — bookings are requests only. To activate escrow holds: finish Stripe onboarding, add the Stripe keys in Vercel, and wire the server routes. Exact steps: <b>docs/STRIPE-ACTIVATION.md</b> in the repo.</div>`;
    return;
  }
  const rows = state.escrowLedger;
  el.innerHTML = rows.length ? rows.map((e) => `
    <article class="card"><div class="card-head">
      <div><div class="gpu">${e.kind} · ${formatMoney(e.amountCents)}</div>
      <div class="meta">${e.id} · booking ${e.reservationId} · ${new Date(e.createdAt).toLocaleDateString()}</div></div>
      <span class="status ${e.status === 'held' ? 'confirmed' : e.status === 'released' ? 'active' : 'cancelled'}">${e.status}</span>
    </div><div class="fineprint">${e.note}</div></article>`).join('')
    : `<div class="empty"><span class="big">💳</span>No holds yet — holds appear here when bookings are made.</div>`;
}

// --- reset -----------------------------------------------------------------------
// Two-tap in-app confirm (no native confirm()): automated and embedded
// browsers auto-dismiss native dialogs, which silently cancelled the reset
// and left reservations, badge and listing changes in place.
let resetArmed = false;
let resetArmTimer = null;
$('#resetDemo').addEventListener('click', async () => {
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
  state = await store.reset(); // async when the backend adapter is active
  $('#matchResults').innerHTML = '';
  lastJob = null; // otherwise the next booking would resurrect the old job's results via refreshMatchResults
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

// --- live availability (simulated demo data) ------------------------------------
// Every 30s one GPU on one listing is taken by, or released back from,
// outside demand. The label always says "simulated" until a real backend
// exists — see the footer. The tick never breaks a booking: it stays inside
// [0, total - maintenance - GPUs held by real reservations].
// With the Supabase adapter active the simulated tick is OFF (the data
// layer forbids the random walk once a backend exists — real provider
// heartbeats replace it; docs/DATA-LAYER.md). Counts then reflect the
// shared catalogue as last synced, and the label says so.
function updateLiveLine() {
  const el = $('#liveLine');
  if (!el) return;
  if (store.adapterName === 'supabase') {
    el.innerHTML = '● Live availability — <b>shared catalogue</b> · counts from the last sync (provider heartbeats not wired yet)';
    return;
  }
  const ago = state.lastLiveTick
    ? Math.max(0, Math.round((Date.now() - new Date(state.lastLiveTick).getTime()) / 1000))
    : null;
  el.innerHTML = `● Live availability — <b>simulated demo data</b> · updated ${ago == null || ago < 5 ? 'just now' : ago + 's ago'}`;
}
setInterval(() => {
  if (store.adapterName === 'supabase') return; // no simulated tick on a real backend
  const change = availabilityTick(state);
  if (!change) return;
  save();
  updateLiveLine();
  if ($('#findView').style.display !== 'none' && !$('#bookingSheet').classList.contains('open')) renderListings();
}, 30000);

// --- init -------------------------------------------------------------------------
buildGpuChips();
renderSteps();
renderListings();
renderBookingsBadge();
updateLiveLine();
setInterval(() => {
  if ($('#bookingsView').style.display !== 'none') renderBookings();
  updateLiveLine();
}, 5000);
