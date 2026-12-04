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

## Known gaps (not bugs — recorded, not hidden)

- **Mouse-drag swipe does not work.** The stepper listens for touch events only (v1); CRM/HCM moved to unified Pointer Events on Dec 4, ComputeGrid has not. Real touch swipe works (verified by CDP touch + phone). Fixing it is a small follow-up, not part of 2.0.
- **The tick is a simulation.** Real provider heartbeats need the Supabase backend (Phase A.4 is schema + interface only; no project exists).
- **No real payments.** Stripe is not connected; the user's Stripe account is not onboarded (his step).

## Regression suite

`node tests/regression.mjs` — 153 checks, all pure-logic (lib.js + store.js). Run: `node tests/regression.mjs`.
`node tests/verify-live.mjs` — 46 headless browser checks at 390px + 1280px (local static server, or `BASE_URL=<live> node tests/verify-live.mjs` for the live site). Desktop runs in a fresh browser launch, not a second context — the shared network state flakes the proxy tunnel (ERR_TUNNEL_CONNECTION_FAILED) even though the relay itself is fine.

PHONE items (verified on the user's phone, never from desktop):
- Swipe between the 3 steps; 390px layout with no overflow; tap flows (filter → match → reserve → confirm → bookings badge); the new panels (match results, verification, calendar) on a real phone.

## Gate

Suite green on Dec 4, 2026: **67 passed, 0 failed** before first deploy.
Fix round Dec 4, 2026 (6 bugs from the live tap-through): **90 passed, 0 failed**, plus 22/22 headless browser checks at 390px (demo totals, provider confirm/start on another provider's listing, usage tick, two-tap reset, no horizontal overflow).
2.0 Dec 4, 2026: **153 passed, 0 failed** (regression) + **46 passed, 0 failed** (headless live, local AND production: matching, verification, calendar, tick, escrow-not-connected, lifecycle, reset, 390px + 1280px, no console errors). Deployment `dpl_2x3wRJS45RFKhyvmn4eddUkArnar`, byte-verified live.
