# QUALITY-BAR — ComputeGrid (AI Compute Marketplace)

Standing rules + proven-good list + regression gate. No fix or update ships unless the suite is green.

## Standing rules (user-set)

1. **3-step UI** (Dec 1, 2026): simple 3-step process — Find capacity → Book it → Track usage. Each step has its own background image and interactive animation, plus a sample showing how it works.
2. **Mobile-fit**: 390px, no overflow, swipe-enabled navigation, less clutter, short crisp screens, few words, visuals over paragraphs, clear Next options.
3. **Fully free**: no paywall, no billing, no capped features. v1 reservations are requests — no payment taken.
4. **User testing** (Nov 29, 2026): every new feature is verified live in the browser to pull the right values; fixes applied for anything found.
5. **Seamless switching** (Dec 4, 2026): when one model/engine falters, the fallback must engage seamlessly — applies to every new build. (ComputeGrid has no model engine in v1; if one is added, this rule binds it.)
6. **Regression gate** (Dec 3, 2026): this suite runs after each fix or update; nothing ships unless green. Phone-only items are marked PHONE and never claimed verified from a desktop check.

## Proven-good list (v1, verified Dec 4, 2026)

- Pricing math is exact integer cents: 8×24h×$2.40 = $460.80; 16×720h×$3.10 = $35,712.00.
- Booking validation: overbooking rejected with the exact GPUs-left message; 0 GPUs / 0 hours / >720h rejected; paused and out-of-window listings not bookable.
- Reservation lifecycle: pending → confirmed → active → completed, with illegal jumps rejected; cancel releases GPUs back to the listing.
- Filters: GPU, region, max price, min GPUs, text search, combined filters; sorts by price / availability / uptime.
- Provider: only my own listings can be paused or repriced; price must be $0.05–$20.00/GPU-hr.
- Usage progress: 5h into 10h = 50%, caps at 100%, 0% before active. Active bookings show usage to 1 decimal place with elapsed time (e.g. "0.0% · 30s used of 24h"), refreshed on a 5s tick.
- Seed data: 10 Toronto-area listings, 268 GPUs listed, cheapest H100 $2.25/GPU-hr (Cologix, North York).
- Demo strip: every number computed from the live catalogue (cheapest-H100 4×24h example = $216.00; H100 ≤$2.50 match line = 52 GPUs free), labelled EXAMPLE, never uses a real-looking reservation id.
- Provider inbox (demo): incoming reservations cover ALL providers, so any booking can be confirmed and started from the Provider tab. My-listings management (pause/reprice) stays own-listings-only.
- Reset demo: two-tap in-app confirm (no native confirm(), which automated/embedded browsers auto-dismiss); clears reservations, badge, listing changes and filters, restores the exact seed data.

## Proven-good list (v2.0, verified Dec 4, 2026)

- **Smarter matching** ("Find compute for my job"): ranked offers with an explainable 0–100 score — price 45, VRAM fit 20, rating 15, speed 10, uptime 10; every part shown, ties break by lower total. A listing ranks only if it can run the job (bookable, enough GPUs free, per-GPU VRAM ≥ model size). Over-budget offers still list, flagged with the exact overage. Verified: 70 GB / 4 GPU / 24h / $250 job ranks eStruxture A100 first ($148.80, 77/100); a 200 GB model matches nothing.
- **Provider verification**: a provider shows "Verified" only when a benchmark score exists, a health check has actually run, and there are 7+ days of uptime history and 5+ reviews. eStruxture is deliberately unverified at seed (no benchmark, health check pending) and labelled "Verification pending — no benchmark yet". Flexential is verified but health-degraded — verified and healthy are different things.
- **Live availability (simulated)**: every 30s one GPU on one listing moves between free and externally reserved; the tick stays inside [0, total − maintenance − GPUs held by real reservations] and records `lastLiveTick`. The UI always labels the counts "simulated demo data" — the label is a requirement, not a nicety.
- **Booking calendar**: next 14 days per listing with free GPUs per day; a reservation covers ceil(hours/24) days from its start date; days with too few free GPUs are blocked. Calendar and listing card agree (both say 32 free for L1 at seed). A booking's start date is stored on the reservation.
- **Escrow (prepared, NOT connected)**: state machine none → held → released | refunded, append-only ledger, tested with `paymentsConnected: true`. In the demo `paymentsConnected` is false and every hold is refused with the activation pointer (docs/STRIPE-ACTIVATION.md). No real money moves.
- **Backend-ready data layer**: the app talks to the store (`store.js`), never localStorage directly; v1 states migrate in place (reservations kept, providers/escrow added). Supabase schema in `supabase/schema.sql` (accounts, providers, provider_uptime, listings, bookings, reviews, payments) mirrors the store exactly; activation is a config change, not a rewrite.

## Proven-good list (Dec 4 fix round, verified Dec 4, 2026)

- **Mouse-drag swipe works.** The stepper moved from touch-only handlers to unified Pointer Events (same pattern as CRM/HCM): mouse drag and real touch swipe share one path, drags starting on text fields/inputs never navigate, short drags (<60px) don't navigate, a real tap on Next/Back/dots still works after a drag (positional click filter — a drag-end click >30px from pointerdown is ignored), and `touch-action: pan-y` keeps vertical scrolling working. Verified headless at 390px and 1280px.
- **Calendar day labels equal the booked date.** Labels are parsed from the ISO date string (`calendarDayLabel` in lib.js), never through `Date`/`toLocaleDateString` — formatting a UTC-midnight date in local time rendered the previous day in Toronto, so the button labelled "Dec 5" booked Dec 6. Regression tests assert label == date for the first three days and all 14 days; headless check reads the label off the live calendar buttons.
- **Ranked offers re-derive from live state.** After any booking, cancellation, confirmation, pause or price change, the ranked list re-renders from current state (previously it only rendered when Run was clicked, so a listing booked to 0 free kept showing "4 of 8 free"). Verified headless: booking NorthStack H100 to 0 drops it from 5 offers to 4; cancelling brings it back. Reset also clears the saved job, so a later booking can't resurrect stale results.
- **Live tick drift is bounded (checked, not changed).** Each tick moves exactly one GPU between free and externally reserved, so counts drift ±1 (e.g. RTX 4090 8 → 9 of 12 free with no bookings) — by design. The bound `0 ≤ available ≤ total − maintenance − GPUs held by live reservations` is documented in lib.js and proven by property tests: 1,000 random ticks plus 300 ticks interleaved with bookings/cancels never break it; a tick can never release a GPU held by a real reservation.

## Proven-good list (Backend wiring, Dec 4, 2026)

- **Supabase adapter built, inert with no keys.** `adapters/supabase.js` (PostgREST over fetch, no SDK) implements the store interface (`load` / `save` / `clear`) against `supabase/schema.sql`. The store picks the adapter from `/api/config` (`store.js` `createAppStore` + `resolveAdapterConfig`); with no `SUPABASE_URL` / `SUPABASE_ANON_KEY` set, the app runs on localStorage with zero behaviour change and no errors — verified live (`/api/config` returns `supabase: null`). If the configured backend is unreachable, the store falls back to localStorage for the session and says so in a toast.
- **Pilot boundary (anon key).** The catalogue (listings, providers, uptime, reviews) is shared through Supabase; bookings, the escrow ledger and the reservation sequence stay in a localStorage mirror (`acm_state_v1_mirror`) because the schema's RLS denies the anon key ALL access to `bookings`/`payments`. First sync with an empty database writes the seed catalogue (same ids L1–L10, same prices). Money is integer cents (the adapter throws on a float); verification is never written as a boolean. The simulated tick is OFF with the Supabase adapter (live line reads "shared catalogue · counts from the last sync").
- **Stripe escrow routes built, gated, zero-dependency.** `api/create-hold` (PaymentIntent `capture_method: 'manual'`, idempotency key per booking), `api/release-hold` (capture), `api/refund-hold` (cancel), `api/stripe-webhook` (HMAC-SHA256 signature verification, 5-min tolerance; routes the four events to held/released/refunded). No Stripe SDK: raw fetch + node:crypto, because the project deploys by uploading files with no build step. All routes sit behind the same-site + per-IP rate-limit guard (`api/_lib.js`). With no `STRIPE_SECRET_KEY` set, every route answers `503 payments_not_connected` and never calls Stripe — verified live. The webhook PATCHes `bookings.payment_status` only when `SUPABASE_SERVICE_ROLE_KEY` is set; until then it verifies, routes, acknowledges and logs.
- **Ledger carries the PaymentIntent id.** `createEscrowHold(state, id, { paymentIntentId })` records it on the ledger entry and the reservation; the ledger stays append-only (double release, hold-after-release and failed transitions all refused and never append).
- **Still NOT activated (the user's steps).** No Supabase project exists, no Stripe keys are set, no money can move. The two things only he can do are in `docs/SUPABASE-ACTIVATION.md` (create the `computegrid` project, run `supabase/schema.sql`, supply the URL + anon key) and `docs/STRIPE-ACTIVATION.md` (finish onboarding for "Atkins international", supply test-mode keys first). Still to build afterwards: the client card flow (Stripe.js Elements confirming the PaymentIntent) — until it lands, `state.paymentsConnected` stays false even with server keys set; `/api/config` reports the server capability separately. Live proving with test cards (4242… succeeds, 4000…9995 fails) waits on the test keys.

## Known gaps (not bugs — recorded, not hidden)

- **The tick is a simulation.** Real provider heartbeats need the Supabase backend (the adapter is built; no project exists yet, so the tick still runs on localStorage).
- **No real payments.** Stripe routes are built but not connected; the user's Stripe account is not onboarded (his step). The client card flow (Stripe.js Elements) is not built yet.

## Regression suite

`node tests/regression.mjs` — 211 checks, all pure-logic (lib.js + store.js + adapters/supabase.js + api/*.js, with a stubbed PostgREST and stubbed Stripe). Run: `node tests/regression.mjs`.
`node tests/verify-live.mjs` — 58 headless browser checks at 390px + 1280px local (64 live: +6 API checks in section 12, LIVE-only). Local static server, or `BASE_URL=<live> node tests/verify-live.mjs` for the live site. Desktop runs in a fresh browser launch, not a second context — the shared network state flakes the proxy tunnel (ERR_TUNNEL_CONNECTION_FAILED) even though the relay itself is fine. The local static server answers `/api/config` with the no-keys config so the boot probe exercises the config path without a 404. Section 12 runs on a separate page in the same context: the Stripe routes deliberately answer 503 with no keys, and Chrome logs each 503 fetch as a console error — those expected 503s must not pollute check 11's "no errors" record for the main page.
**Flake note (pre-existing, not this round):** check 7a ("30s tick ran") can fail when the randomly-picked listing cannot move — on untouched listings a +1 pick is a null (~50% per tick), so 2–3 consecutive null ticks fail it. It failed once on the live run for this round and passed on the immediate re-run with no code change. The tick itself is proven deterministically by the regression property tests (1,000 random ticks + 300 interleaved with bookings/cancels).

PHONE items (verified on the user's phone, never from desktop):
- Swipe between the 3 steps; 390px layout with no overflow; tap flows (filter → match → reserve → confirm → bookings badge); the new panels (match results, verification, calendar) on a real phone.

## Gate

Suite green on Dec 4, 2026: **67 passed, 0 failed** before first deploy.
Fix round Dec 4, 2026 (6 bugs from the live tap-through): **90 passed, 0 failed**, plus 22/22 headless browser checks at 390px (demo totals, provider confirm/start on another provider's listing, usage tick, two-tap reset, no horizontal overflow).
2.0 Dec 4, 2026: **153 passed, 0 failed** (regression) + **46 passed, 0 failed** (headless live, local AND production: matching, verification, calendar, tick, escrow-not-connected, lifecycle, reset, 390px + 1280px, no console errors). Deployment `dpl_2x3wRJS45RFKhyvmn4eddUkArnar`, byte-verified live.
Fix round Dec 4, 2026 (4 items from the 2.0 live acceptance test: mouse-drag swipe, calendar labels one day behind, ranked offers going stale after a booking, tick-drift bound check): **167 passed, 0 failed** (regression) + **58 passed, 0 failed** (headless live, local AND production). Deployment `dpl_Fc4FcpkaaSExDMmc4R2TTqqufCqc`, byte-verified live (app.js + lib.js SHA-256 match the repo).
Backend wiring Dec 4, 2026 (Supabase adapter + Stripe escrow routes, both built, neither activated): **211 passed, 0 failed** (regression) + **58 passed, 0 failed** (headless live, local) + **64 passed, 0 failed** (headless live, production, incl. 6 API checks). Deployment `dpl_249gvzwNffhDMXkiw9Zq3vvWjA5A`, byte-verified live (app.js + lib.js + store.js + adapters/supabase.js SHA-256 match the repo; /api/config + all four Stripe routes return the expected no-keys responses). Note: the first production run failed 7a (the pre-existing tick flake, see above) and the harness (section 12 ran on the closed first-browser page — moved before section 10, now on its own page); the re-run after those two harness fixes is the green 64/64.
