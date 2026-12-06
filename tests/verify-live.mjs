// ComputeGrid 2.0 — headless browser verification.
// Run: node tests/verify-live.mjs            (local static server)
//      BASE_URL=https://ai-compute-marketplace.vercel.app node tests/verify-live.mjs   (live)
// Serves the repo dir over http for local runs; live https runs go through
// the VM egress proxy via HCM's proxy-relay (same pattern as hcm-verify.js).
// Timezone America/Toronto so seed dates read correctly.
// Covers: the landing page at / (section 0: hero, proof figures computed
// from the seed, 3 steps, feature cards, free note, CTA reaching the app),
// v1 flows (browse/filter/book/confirm/start/complete/reset) plus
// 2.0 (matching, verification, calendar, tick, escrow-not-connected) plus
// the Dec 5 benchmark round (section 13: live-derived demo strip, uptime
// bars + axis, no clipped labels at 390px, sheet slide + tab fade).
// NOT verified here and owed to the user's phone: a real finger swipe and
// a real-phone eyeball of the new panels.
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
// playwright-core is CommonJS (same as hcm-verify.js); ESM directory
// imports are not supported, so load it via require.
const { chromium } = require('/home/hatch/workspace/.pwtest/node_modules/playwright-core');
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import net from 'node:net';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const CHROME = '/home/hatch/workspace/.pwtest/chrome-extract/opt/google/chrome/chrome';
const RELAY = '/home/hatch/workspace/hcm/tests/proxy-relay.mjs';
const RELAY_PORT = 3129;
const PORT = 3133;
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BASE = (process.env.BASE_URL || `http://localhost:${PORT}`).replace(/\/$/, '');
const APP_URL = `${BASE}/app.html`; // the app itself; BASE (/) is the landing page
const LIVE = Boolean(process.env.BASE_URL);

let passed = 0, failed = 0;
const failures = [];
function check(name, cond, extra = '') {
  if (cond) { passed++; console.log(`  PASS ${name}`); }
  else { failed++; failures.push(name); console.log(`  FAIL ${name} ${extra}`); }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const MIME = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.json': 'application/json' };
function serve() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const urlPath = decodeURIComponent(req.url.split('?')[0]);
      // Local stand-in for the serverless config endpoint: no keys are
      // set anywhere in the local run, so the app must take the
      // localStorage path — the same JSON the live route returns with no
      // env vars. (Without this the boot probe 404s and the browser logs
      // a console error for the failed load.)
      if (urlPath === '/api/config') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ supabase: null, stripePublishableKey: null, paymentsConnected: false }));
        return;
      }
      let file = path.join(ROOT, urlPath === '/' ? 'index.html' : urlPath);
      if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
        res.writeHead(404); res.end('not found'); return;
      }
      res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
      fs.createReadStream(file).pipe(res);
    });
    try { spawnSync('fuser', ['-k', `${PORT}/tcp`], { stdio: 'ignore' }); } catch { /* ignore */ }
    server.listen(PORT, () => resolve(server));
  });
}
function waitForPort(port, tries = 20) {
  return new Promise((resolve) => {
    let n = 0;
    const tick = () => {
      const s = net.connect(port, '127.0.0.1');
      s.on('connect', () => { s.end(); resolve(true); });
      s.on('error', () => { if (++n >= tries) resolve(false); else setTimeout(tick, 500); });
    };
    tick();
  });
}
async function startRelay() {
  if (await waitForPort(RELAY_PORT, 2)) return null;
  const proc = spawn(process.execPath, [RELAY], { stdio: 'ignore' });
  proc.on('error', () => undefined);
  return (await waitForPort(RELAY_PORT)) ? proc : null;
}
async function waitForText(page, selector, text, timeout = 12000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    const t = await page.locator(selector).first().innerText().catch(() => '');
    if (t.includes(text)) return true;
    await sleep(400);
  }
  return false;
}

let server = null, browser = null, relayProc = null;
try {
  if (!LIVE) server = await serve();
  const contextOpts = { timezoneId: 'America/Toronto', viewport: { width: 390, height: 844 } };
  if (BASE.startsWith('https://')) {
    relayProc = await startRelay();
    if (relayProc || (await waitForPort(RELAY_PORT, 2))) contextOpts.proxy = { server: `http://127.0.0.1:${RELAY_PORT}` };
    else console.log('WARN: proxy relay unavailable; live run may fail');
  }
  // --ignore-certificate-errors: the VM egress proxy MITMs TLS, so the
  // extracted Chrome distrusts the live cert chain. The site's own cert is
  // fine (curl verifies it); this flag is harness-only, never the app.
  browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox', '--ignore-certificate-errors'] });
  const ctx = await browser.newContext(contextOpts);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + String(e).slice(0, 300)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text().slice(0, 300)); });

  // ---- 0. Landing page (root URL) — hero front door, app one click away ----
  await page.goto(BASE, { waitUntil: 'networkidle' });
  check('0a hero headline says what the app does', (await page.locator('.land-hero h1').innerText()).includes('Spare GPUs'));
  const heroCta = page.locator('.land-hero .land-ctas .btn').first();
  check('0b hero CTA links to the app (app.html)', (await heroCta.getAttribute('href')) === 'app.html');
  // Proof figures are computed from the seed catalogue in lib.js — the
  // same data the app lists — never hard-coded showcase numbers.
  check('0c proof strip shows 10 listings', (await page.locator('#proofListings').innerText()) === '10');
  check('0d proof strip shows 268 GPUs', (await page.locator('#proofGpus').innerText()) === '268');
  check('0e proof strip shows cheapest H100 $2.25/GPU-hr', (await page.locator('#proofH100').innerText()) === '$2.25/GPU-hr');
  check('0f how-it-works has 3 steps', (await page.locator('.land-step').count()) === 3);
  check('0g 4 feature cards', (await page.locator('.land-feature').count()) === 4);
  check('0h free note present', (await page.locator('.land-free').innerText()).toLowerCase().includes('free'));
  const closeCta = page.locator('.land-close .btn');
  check('0i closing CTA links to the app', (await closeCta.getAttribute('href')) === 'app.html');
  const landOverflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  check('0j no horizontal overflow on the landing page at 390px', landOverflow <= 1, `overflow=${landOverflow}px`);
  check('0k hero animates in (fade/slide)', (await page.locator('.land-hero').evaluate((el) => getComputedStyle(el).animationName)) === 'landIn');
  // The CTA must actually reach the app.
  await heroCta.click();
  await page.waitForSelector('#listings .card', { timeout: 15000 });
  check('0l hero CTA opens the app (listings render)', (await page.locator('#listings .card').count()) === 10);

  const today = await page.evaluate(() => new Date().toISOString().slice(0, 10));
  const dPlus = (n) => { const d = new Date(`${today}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

  // ---- 1. Landing / v1 browse ----
  check('1a stepper present (3 steps)', (await page.locator('.step').count()) === 3);
  check('1b demo strip shows computed $216.00', await waitForText(page, '#demoScreen', '$216.00'));
  check('1c 10 listings render', (await page.locator('#listings .card').count()) === 10);
  check('1d results count mentions 10 listings', (await page.locator('#resultsCount').innerText()).includes('10 listings'));
  check('1e live line labels the data simulated', (await page.locator('#liveLine').innerText()).includes('simulated demo data'));
  check('1f footer says Stripe not connected', (await page.locator('footer').innerText()).includes('Stripe is not connected'));

  // ---- 2. Smarter matching ----
  check('2a match panel present', (await page.locator('#matchPanel').count()) === 1);
  await page.locator('#runMatch').click();
  await page.waitForSelector('#matchResults .match-card', { timeout: 5000 });
  const matchCards = page.locator('#matchResults .match-card');
  check('2b 5 ranked offers for the default job', (await matchCards.count()) === 5);
  const top = await matchCards.first().innerText();
  check('2c top offer is eStruxture A100 $148.80', top.includes('eStruxture') && top.includes('$148.80'));
  check('2d top score is 77/100', top.includes('77/100'));
  check('2e score parts shown (price/fit/rating/speed/uptime)', ['price', 'fit', 'rating', 'speed', 'uptime'].every((k) => top.includes(k)));
  check('2f excluded line names VRAM', (await page.locator('#matchResults').innerText()).includes('VRAM too small'));
  check('2g over-budget H200 flagged with $47.60', (await page.locator('#matchResults').innerText()).includes('Over budget by $47.60'));
  // Reserve from the top match prefills the sheet.
  await matchCards.first().locator('[data-match-reserve]').click();
  await page.waitForSelector('#bookingSheet.open', { timeout: 5000 });
  const sheetText = await page.locator('#sheetBody').innerText();
  check('2h match Reserve prefills 4 GPUs x 24h', sheetText.includes('4') && sheetText.includes('24h') && sheetText.includes('$148.80'));
  await page.locator('#sheetClose').click();

  // ---- 3. Verification badges + panel ----
  const cardsText = await page.locator('#listings').innerText();
  check('3a cards show Verified badges', cardsText.includes('✓ Verified'));
  check('3b cards show Verification pending (eStruxture)', cardsText.includes('Verification pending'));
  check('3c cards show health + benchmark', cardsText.includes('Healthy') && cardsText.includes('Bench 98'));
  await page.locator('#listings .card[data-id="L1"]').click();
  await page.waitForSelector('#bookingSheet.open', { timeout: 5000 });
  const sheet2 = await page.locator('#sheetBody').innerText();
  check('3d sheet verification panel: benchmark 98/100', sheet2.includes('98/100'));
  check('3e sheet verification panel: health + 30-day uptime', sheet2.includes('Healthy') && sheet2.includes('30 days'));
  check('3f sheet shows a review', sheet2.includes('Priya N.'));
  check('3g sheet escrow note says not connected', sheet2.includes('Payment — not connected'));
  await page.locator('#sheetClose').click();

  // ---- 4. Calendar + future booking on L10 (4 free) ----
  const target = dPlus(2);
  await page.locator('#listings .card[data-id="L10"]').click();
  await page.waitForSelector('#bookingSheet.open', { timeout: 5000 });
  check('4a calendar renders 14 days', (await page.locator('.cal-day').count()) === 14);
  // Fix round Dec 4: calendar labels must equal the date they book
  // (toLocaleDateString in America/Toronto rendered Dec 6 as "Dec 5").
  const calLabels = [];
  for (let i = 0; i < 3; i++) {
    const el = page.locator('.cal-day').nth(i);
    calLabels.push({ date: await el.getAttribute('data-date'), label: await el.locator('span').innerText() });
  }
  const monthName = (iso) => ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][Number(iso.slice(5, 7)) - 1] + ' ' + Number(iso.slice(8, 10));
  check('4e calendar labels match their dates (first 3 days)', calLabels.every((c) => c.label === monthName(c.date)), JSON.stringify(calLabels));
  await page.locator(`.cal-day[data-date="${target}"]`).click();
  // Set GPUs to 4 (all free on L10).
  for (let i = 0; i < 3; i++) await page.locator('#gpuPlus').click();
  const total4 = await page.locator('.total-box b').innerText();
  check('4b 4 GPUs x 24h on L10 totals $225.60', total4.includes('$225.60'));
  await page.locator('#confirmReserve').click();
  await page.waitForSelector('#bookingsView:not([style*="none"])', { timeout: 5000 }).catch(() => {});
  const bookingsText = await page.locator('#bookingsList').innerText();
  check('4c reservation appears in My bookings', bookingsText.includes('R0001') && bookingsText.includes('NorthStack'));
  // Reopen L10: that day is now blocked (0 free).
  await page.locator('.tab[data-tab="find"]').click();
  await page.locator('#listings .card[data-id="L10"]').click();
  await page.waitForSelector('#bookingSheet.open', { timeout: 5000 });
  const dayCell = page.locator(`.cal-day[data-date="${target}"]`);
  check('4d booked day shows 0 free and is blocked', (await dayCell.innerText()).includes('0') && (await dayCell.isDisabled()));
  await page.locator('#sheetClose').click();
  // Fix round Dec 4: ranked offers re-derive after a booking — the sold-out
  // NorthStack H100 must drop out of the list, not keep showing "4 of 8 free".
  const matchAfterBook = await page.locator('#matchResults').innerText();
  check('4f ranked offers refresh after booking (4 offers, no NorthStack H100)', (await page.locator('#matchResults .match-card').count()) === 4 && !matchAfterBook.includes('NorthStack'), matchAfterBook.slice(0, 200));

  // ---- 5. Provider tab: verification + escrow ----
  await page.locator('.tab[data-tab="provider"]').click();
  const provText = await page.locator('#providerView').innerText();
  check('5a provider verification lists all 5 providers', ['Equinix', 'Cologix', 'eStruxture', 'Flexential', 'NorthStack Compute'].every((n) => provText.includes(n)));
  check('5b eStruxture labelled pending in provider tab', provText.includes('Pending') && provText.includes('no benchmark'));
  check('5c escrow section says payments not connected', provText.includes('Payments are not connected'));
  check('5d incoming reservations show the L10 booking', provText.includes('R0001'));

  // ---- 6. Full lifecycle: confirm -> start -> complete (releases GPUs) ----
  // NOTE: the status pill renders uppercase (text-transform), so innerText
  // reads CONFIRMED / ACTIVE / COMPLETED — compare case-insensitively.
  await page.locator('[data-confirm="R0001"]').click();
  await sleep(300);
  check('6a provider confirms R0001', (await page.locator('#providerView').innerText()).toLowerCase().includes('confirmed'));
  await page.locator('[data-start="R0001"]').click();
  await sleep(300);
  check('6b provider starts R0001', (await page.locator('#providerView').innerText()).toLowerCase().includes('active'));
  await page.locator('[data-complete="R0001"]').click();
  await sleep(300);
  const afterComplete = await page.locator('#providerView').innerText();
  check('6c provider completes R0001', afterComplete.toLowerCase().includes('completed'));
  await page.locator('.tab[data-tab="find"]').click();
  const l10After = await page.locator('#listings .card[data-id="L10"]').innerText();
  check('6d L10 stays 0 of 8 free after completion (capacity was used, not released)', l10After.includes('0 of 8 free'));
  // Cancel path: a cancelled booking releases its GPUs (v1 proven-good).
  await page.locator('#listings .card[data-id="L5"]').click();
  await page.waitForSelector('#bookingSheet.open', { timeout: 5000 });
  await page.locator('#confirmReserve').click();
  await sleep(400);
  await page.locator('.tab[data-tab="find"]').click();
  const l5AfterBook = await page.locator('#listings .card[data-id="L5"]').innerText();
  check('6e booking 1 GPU drops L5 to 7 of 12 free', l5AfterBook.includes('7 of 12 free'));
  await page.locator('.tab[data-tab="bookings"]').click();
  await page.locator('[data-cancel]').first().click();
  await sleep(400);
  await page.locator('.tab[data-tab="find"]').click();
  const l5AfterCancel = await page.locator('#listings .card[data-id="L5"]').innerText();
  check('6f cancelling releases the GPU back (L5 8 of 12 free)', l5AfterCancel.includes('8 of 12 free'));

  // ---- 6g-6i. Fix round Dec 4: ranked offers re-derive after a
  // cancellation too. Small job (14 GB model, 1 GPU) so the RTX 4090 ranks.
  // (L10 is sold out at this point, so 9 offers, not 10.)
  await page.locator('#jobModel').selectOption('14');
  await page.locator('#jobGpus').fill('1');
  await page.locator('#runMatch').click();
  await page.waitForSelector('#matchResults .match-card', { timeout: 5000 });
  const smallCount = await page.locator('#matchResults .match-card').count();
  check('6g small job ranks 9 offers incl. RTX 4090 (L10 sold out)', smallCount === 9 && (await page.locator('#matchResults').innerText()).includes('RTX 4090'), `count=${smallCount}`);
  const rtxCard = page.locator('#matchResults .match-card', { hasText: 'RTX 4090' }).first();
  await rtxCard.locator('[data-match-reserve]').click();
  await page.waitForSelector('#bookingSheet.open', { timeout: 5000 });
  await page.locator('#confirmReserve').click();
  await sleep(400);
  await page.locator('.tab[data-tab="find"]').click();
  const rtxAfterBook = await page.locator('#matchResults .match-card', { hasText: 'RTX 4090' }).first().innerText();
  check('6h booking 1 RTX 4090 refreshes the offer to 7 of 12 free', rtxAfterBook.includes('7 of 12 free'), rtxAfterBook.slice(0, 200));
  await page.locator('.tab[data-tab="bookings"]').click();
  await page.locator('[data-cancel="R0003"]').click();
  await sleep(400);
  await page.locator('.tab[data-tab="find"]').click();
  const rtxAfterCancel = await page.locator('#matchResults .match-card', { hasText: 'RTX 4090' }).first().innerText();
  check('6i cancelling refreshes the offer back to 8 of 12 free', rtxAfterCancel.includes('8 of 12 free'), rtxAfterCancel.slice(0, 200));

  // ---- 7. Live tick: wait for the 30s tick, state must record it ----
  // Poll up to ~70s: a tick that cannot move (sold-out listing picked,
  // or ceiling reached) records nothing, so the first tick is not guaranteed.
  let ticked = null;
  for (let i = 0; i < 14 && !ticked; i++) {
    await sleep(5000);
    ticked = await page.evaluate(() => {
      try { return JSON.parse(localStorage.getItem('acm_state_v1') || '{}').lastLiveTick || null; } catch { return null; }
    });
  }
  check('7a 30s tick ran (lastLiveTick set)', typeof ticked === 'string' && ticked.length > 0);
  check('7b live line still labels the data simulated after the tick', (await page.locator('#liveLine').innerText()).includes('simulated demo data'));

  // ---- 8. Swipe: mouse drag + touch (unified Pointer Events) + 390px overflow ----
  // Fix round Dec 4: the stepper was touch-only; mouse drags selected text
  // instead of swiping. Both paths now use Pointer Events (CRM/HCM pattern).
  async function touchSwipe(pg, x0, y0, x1, y1) {
    const cdp = await pg.context().newCDPSession(pg);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x0, y: y0, id: 1 }] });
    for (let i = 1; i <= 8; i++) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x0 + ((x1 - x0) * i) / 8, y: y0 + ((y1 - y0) * i) / 8, id: 1 }] });
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  }
  async function mouseDrag(pg, x0, y0, x1, y1) {
    await pg.mouse.move(x0, y0);
    await pg.mouse.down();
    for (let i = 1; i <= 8; i++) await pg.mouse.move(x0 + ((x1 - x0) * i) / 8, y0 + ((y1 - y0) * i) / 8);
    await pg.mouse.up();
  }
  const stepOf = async () => page.locator('.dot.on').evaluate((el) => [...el.parentElement.children].indexOf(el));
  await page.locator('.dot[data-i="0"]').click();
  await sleep(300);
  check('8a stepper starts on step 1', (await stepOf()) === 0);
  await mouseDrag(page, 300, 150, 120, 150);
  await sleep(500);
  check('8b mouse drag moves to the next step', (await stepOf()) === 1);
  await mouseDrag(page, 300, 150, 270, 150); // short drag (<60px): must NOT navigate
  await sleep(400);
  check('8c short mouse drag does not change step', (await stepOf()) === 1);
  await page.locator('#nextStep').click(); // a real tap still works after a drag
  await sleep(400);
  check('8d tap on Next still advances', (await stepOf()) === 2);
  await mouseDrag(page, 120, 150, 300, 150); // drag right: back a step
  await sleep(500);
  check('8e mouse drag right moves to the previous step', (await stepOf()) === 1);
  await touchSwipe(page, 300, 150, 120, 150); // real touch still works
  await sleep(500);
  check('8f touch swipe still moves to the next step', (await stepOf()) === 2);
  // A drag starting on a text field must NOT navigate.
  const searchBox = await page.locator('#searchInput').boundingBox();
  await page.locator('#searchInput').click();
  await mouseDrag(page, searchBox.x + searchBox.width - 20, searchBox.y + searchBox.height / 2, searchBox.x + 20, searchBox.y + searchBox.height / 2);
  await sleep(400);
  check('8g drag starting on the search field does not change step', (await stepOf()) === 2);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  check('8h no horizontal overflow at 390px', overflow <= 1, `overflow=${overflow}px`);

  // ---- 9. Reset restores the seed ----
  await page.locator('#resetDemo').click();
  await page.locator('#resetDemo').click();
  await sleep(400);
  check('9a reset clears the bookings badge', (await page.locator('#bookingsBadge').isVisible()) === false);
  check('9b reset restores 10 listings', (await page.locator('#listings .card').count()) === 10);
  check('9c match results cleared by reset', (await page.locator('#matchResults .match-card').count()) === 0);

  // ---- 13. Dec 5 benchmark: every figure computed, every bar labelled,
  // no clipped labels at 390px, smooth transitions ----
  // The Model select's default option used to read "Custom — set size
  // below" and rendered truncated ("Custom — set size be…") at 390px.
  check('13a model select default label is short enough to show in full', (await page.locator('#jobModel').evaluate((el) => el.options[0].text)) === 'Custom size');
  // The card foot used to wrap to two lines with a dangling ISO date
  // ("…till 2027-01-31"). Now one line, formatted date.
  const foot1 = page.locator('#listings .card[data-id="L1"] .card-foot .uptime');
  check('13b card foot is a single line with a formatted date', (await foot1.innerText()).includes('till Jan 31, 2027') && (await foot1.evaluate((el) => el.getBoundingClientRect().height)) <= 20, await foot1.innerText());
  // Uptime bars: heights must fit the 34px strip, and the axis must carry
  // the numbers (low/avg with units) — the old bars were up to 48px tall
  // and overlapped the row above the chart, with no axis at all.
  await page.locator('#listings .card[data-id="L1"]').click();
  await page.waitForSelector('#bookingSheet.open', { timeout: 5000 });
  const bars = await page.evaluate(() => {
    const wrap = document.querySelector('.uptime-bars');
    const hs = [...wrap.querySelectorAll('i')].map((b) => Math.round(b.getBoundingClientRect().height));
    return { wrapH: Math.round(wrap.getBoundingClientRect().height), max: Math.max(...hs), n: hs.length };
  });
  check('13c uptime bars fit inside the 34px strip (30 bars)', bars.wrapH === 34 && bars.max <= 34 && bars.n === 30, JSON.stringify(bars));
  const axisText = await page.locator('.uptime-axis').innerText();
  check('13d uptime axis shows endpoints + low/avg with units', axisText.includes('30 days ago') && axisText.includes('today') && /low 9\d\.\d+% · avg 9\d\.\d+%/.test(axisText), axisText);
  const sheetText13 = await page.locator('#sheetBody').innerText();
  check('13e Available cell shows a formatted date, not ISO', sheetText13.includes('Dec 4, 2026') && sheetText13.includes('Jan 31, 2027') && !sheetText13.includes('2026-12-04'), sheetText13.slice(0, 200));
  // The sheet must actually slide in — poll for a mid-transition frame.
  // (The old display:none swap popped it in with no animation at all.)
  // A fixed 110ms sample does not work here: this headless VM takes
  // ~1.5s to start the transition after the class change (first layout
  // of the newly visible sheet in software rendering), so poll until the
  // sheet passes through a top strictly between closed and settled. A pop
  // would jump straight from closed to settled with no intermediate top.
  // The sheet must actually slide in — sample its top on every frame
  // while it opens. (The old display:none swap popped it in with no
  // animation at all.) The sampler runs inside the page at ~16ms so it
  // catches intermediate frames of the 300ms slide; polling from Node is
  // too slow — the first Node-side sample already saw it settled.
  await page.locator('#sheetClose').click();
  await sleep(500);
  const closedTop = await page.locator('#bookingSheet').evaluate((el) => el.getBoundingClientRect().top);
  const sampler = page.evaluate(async () => {
    const el = document.querySelector('#bookingSheet');
    const tops = [];
    const t0 = performance.now();
    while (performance.now() - t0 < 2000) {
      tops.push(Math.round(el.getBoundingClientRect().top));
      await new Promise((r) => setTimeout(r, 16));
    }
    return tops;
  });
  await sleep(50); // let the sampler start before the click
  await page.locator('#listings .card[data-id="L1"]').click();
  const tops = await sampler;
  const finalTop = tops[tops.length - 1];
  const midTop = tops.find((t) => t < closedTop && t > finalTop);
  check('13f booking sheet slides in (a mid-transition top is observed)', midTop !== undefined && finalTop < closedTop, `closed=${Math.round(closedTop)} mid=${midTop} final=${finalTop} tops=${tops.join(',')}`);
  await page.locator('#sheetClose').click();
  await sleep(400);
  // Tab switches fade in.
  await page.locator('.tab[data-tab="provider"]').click();
  check('13g provider view fades in on tab switch', (await page.locator('#providerView').evaluate((el) => getComputedStyle(el).animationName)) === 'viewIn');
  // Demo strip frame 3 is live-derived. After the reset there are no
  // bookings: a full rotation must never show the old hard-coded 62%,
  // and the example frame must appear. Then a real active booking must
  // show its real usage in the strip.
  await page.locator('.tab[data-tab="find"]').click();
  const seenCaptions = new Set();
  let sawExample = false, saw62 = false;
  for (let i = 0; i < 30; i++) {
    const cap = await page.locator('#demoCaption').innerText().catch(() => '');
    const scr = await page.locator('#demoScreen').innerText().catch(() => '');
    seenCaptions.add(cap);
    if (cap.includes('example booking, live price')) sawExample = true;
    if (scr.includes('62%')) saw62 = true;
    await sleep(400);
  }
  check('13h demo strip rotates through the example frame with no bookings', sawExample, [...seenCaptions].join(' | '));
  check('13i demo strip never shows the old hard-coded 62% anywhere in a full rotation', !saw62);
  await page.locator('#listings .card[data-id="L5"]').click();
  await page.waitForSelector('#bookingSheet.open', { timeout: 5000 });
  await page.locator('#confirmReserve').click();
  await sleep(400);
  await page.locator('.tab[data-tab="provider"]').click();
  await page.locator('[data-confirm="R0001"]').click();
  await sleep(300);
  await page.locator('[data-start="R0001"]').click();
  await sleep(300);
  await page.locator('.tab[data-tab="find"]').click();
  const liveStrip = await waitForText(page, '#demoCaption', 'your live booking', 15000);
  const stripText = await page.locator('#demoScreen').innerText();
  check('13j demo strip shows the real active booking (live usage, no 62%)', liveStrip && stripText.includes('used of 24h') && !stripText.includes('62%'), stripText.slice(0, 200));

  // ---- 12. Backend wiring (LIVE only: the local static server has no functions) ----
  // Runs here, before section 10 closes the first browser. The checks run
  // on a SEPARATE page in the same context (no console listeners on it):
  // the Stripe routes deliberately answer 503 with no keys set, and Chrome
  // logs each 503 fetch as a console error — those expected 503s must not
  // pollute check 11's "no errors" record for the main page.
  // With no keys set in Vercel, /api/config must report "no backend" and
  // every Stripe route must refuse with 503 payments_not_connected — the
  // app keeps working on localStorage and no money can move.
  if (LIVE) {
    const apiPage = await ctx.newPage();
    await apiPage.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 60000 });
    const apiFetch = (path, opts) => apiPage.evaluate(async ({ path, opts }) => {
      const r = await fetch(path, opts);
      const text = await r.text();
      let json = null;
      try { json = JSON.parse(text); } catch { /* non-JSON body */ }
      return { status: r.status, json, text: text.slice(0, 200) };
    }, { path, opts });
    const cfg = await apiFetch('/api/config');
    check('12a /api/config reports no Supabase backend', cfg.status === 200 && cfg.json && cfg.json.supabase === null, JSON.stringify(cfg.json));
    check('12b /api/config reports payments not connected', cfg.json && cfg.json.paymentsConnected === false && cfg.json.stripePublishableKey === null);
    const hold = await apiFetch('/api/create-hold', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ bookingId: 'R0001', amountCents: 22560 }) });
    check('12c /api/create-hold without keys -> 503 payments_not_connected', hold.status === 503 && hold.json && hold.json.error === 'payments_not_connected', `status=${hold.status} ${hold.text}`);
    const rel = await apiFetch('/api/release-hold', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ paymentIntentId: 'pi_test_1', bookingId: 'R0001' }) });
    check('12d /api/release-hold without keys -> 503', rel.status === 503 && rel.json && rel.json.error === 'payments_not_connected');
    const ref = await apiFetch('/api/refund-hold', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ paymentIntentId: 'pi_test_1', bookingId: 'R0001' }) });
    check('12e /api/refund-hold without keys -> 503', ref.status === 503 && ref.json && ref.json.error === 'payments_not_connected');
    const hook = await apiFetch('/api/stripe-webhook', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    check('12f /api/stripe-webhook without a secret -> 503', hook.status === 503 && hook.json && hook.json.error === 'payments_not_connected');
    await apiPage.close();
  }

  // ---- 10. Desktop 1280px — fresh browser, not a second context ----
  // A second context in the same browser instance flakes the proxy tunnel
  // (ERR_TUNNEL_CONNECTION_FAILED) even though the relay itself is fine
  // (verified: sequential curl CONNECTs through it return 200). A fresh
  // browser launch sidesteps the shared network state.
  await browser.close();
  browser = null;
  const browser2 = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox', '--ignore-certificate-errors'] });
  const ctx2 = await browser2.newContext({ timezoneId: 'America/Toronto', viewport: { width: 1280, height: 900 }, ...(contextOpts.proxy ? { proxy: contextOpts.proxy } : {}) });
  const pg2 = await ctx2.newPage();
  pg2.on('pageerror', (e) => errors.push('desktop pageerror: ' + String(e).slice(0, 200)));
  pg2.on('console', (m) => { if (m.type() === 'error') errors.push('desktop console: ' + m.text().slice(0, 200)); });
  await pg2.goto(BASE, { waitUntil: 'networkidle', timeout: 60000 });
  check('10a landing page: hero renders at 1280px', (await pg2.locator('.land-hero h1').innerText()).includes('Spare GPUs'));
  const overflowHero2 = await pg2.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  check('10a2 no horizontal overflow on the landing page at 1280px', overflowHero2 <= 1, `overflow=${overflowHero2}px`);
  await pg2.goto(APP_URL, { waitUntil: 'networkidle', timeout: 60000 });
  await pg2.waitForSelector('#listings .card', { timeout: 15000 });
  const overflow2 = await pg2.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  check('10a no horizontal overflow at 1280px', overflow2 <= 1, `overflow=${overflow2}px`);
  check('10b match panel present on desktop', (await pg2.locator('#matchPanel').count()) === 1);
  check('10c desktop shows Verified badges', (await pg2.locator('#listings').innerText()).includes('✓ Verified'));
  // Fix round Dec 4: mouse-drag swipe works on desktop too.
  const dStep0 = await pg2.locator('.dot.on').evaluate((el) => [...el.parentElement.children].indexOf(el));
  await pg2.mouse.move(700, 200);
  await pg2.mouse.down();
  for (let i = 1; i <= 8; i++) await pg2.mouse.move(700 - (300 * i) / 8, 200);
  await pg2.mouse.up();
  await sleep(500);
  const dStep1 = await pg2.locator('.dot.on').evaluate((el) => [...el.parentElement.children].indexOf(el));
  check('10d mouse drag advances the stepper on desktop', dStep1 === dStep0 + 1, `step ${dStep0} -> ${dStep1}`);
  await browser2.close();

  check('11 no page/console errors throughout', errors.length === 0, errors.slice(0, 3).join(' | '));
} catch (e) {
  failed++;
  failures.push('harness: ' + String(e).slice(0, 300));
  console.log('  FAIL harness', String(e).slice(0, 500));
} finally {
  if (browser) await browser.close();
  if (server) server.close();
  if (relayProc) relayProc.kill();
}

console.log(`\n${passed} passed, ${failed} failed`);
if (failures.length) console.log('failures:', failures.join(' | '));
process.exit(failed ? 1 : 0);
