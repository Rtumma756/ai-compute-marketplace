# ComputeGrid — AI Compute Marketplace

A marketplace for distributing AI compute capacity available from local data centres. Data centres list spare GPU capacity; buyers browse, filter and reserve it.

**Live:** https://ai-compute-marketplace.vercel.app
**Repo:** https://github.com/Rtumma756/ai-compute-marketplace

## What it does (v1)

3 steps, per the standing build rule:

1. **Find capacity** — browse GPU listings (H100, H200, A100, L40S, RTX 4090, A10) from Toronto-area data centres. Filter by GPU, region, max price, min GPUs free, and text search. Sort by price, availability, or uptime.
2. **Book it** — pick a listing, choose GPU count and hours, see the exact total before reserving. A reservation is a request (status: pending) — no payment in v1.
3. **Track usage** — My bookings shows status (pending → confirmed → active → completed) with a live usage bar; the Provider tab lets the data centre confirm, start, complete, pause, or reprice listings.

## Stack

- Static site: `index.html` (landing page — hero front door) + `app.html` (the app itself) + `styles.css` + `app.js` (ES module) + `lib.js` (pure logic, shared with tests). No build step, no backend, no sign-in. The landing page's proof figures (listings, GPUs, cheapest H100) are computed at load from the same seed catalogue the app lists — never hard-coded.
- All data in the browser (`localStorage`, key `acm_state_v1`). Seeded with 10 realistic Toronto-area listings (268 GPUs). "Reset demo" restores the seed.
- Money is integer cents everywhere — pricing math is exact.

## What it does (v2.0, Dec 4, 2026)

Everything in v1, plus:

1. **Smarter matching** — "Find compute for my job": enter model size, GPUs, hours, budget (and GPU type) and get ranked offers with a transparent 0–100 score (price 45, VRAM fit 20, rating 15, speed 10, uptime 10) and a reason line per offer. Over-budget offers still list, flagged with the exact overage.
2. **Provider verification** — every provider shows a benchmark score, health-check status, 30-day uptime history, and reviews. "Verified" appears only when the data supports it; eStruxture is labelled "Verification pending" (no benchmark, health check not run).
3. **Live availability** — per-listing GPU status (free / reserved / in maintenance) that moves on a 30-second tick, labelled **simulated demo data** until a real backend exists. Each listing also has a 14-day booking calendar; existing reservations block days.
4. **Backend-ready data model** — the store is abstracted behind a data-layer interface (`store.js`); the Supabase schema ships in `supabase/schema.sql` (accounts, providers, listings, bookings, reviews, payments) with activation steps in `docs/SUPABASE-ACTIVATION.md`. No Supabase project exists yet — that needs the user's go-ahead.
5. **Stripe escrow (prepared, not connected)** — checkout flow + escrow state machine (hold → release on completion / refund on cancellation) built in the UI with a clearly-marked "not connected" state. No real payments: the user's Stripe account is not onboarded (his step). Activation steps in `docs/STRIPE-ACTIVATION.md`.

## Tests

```
node tests/regression.mjs   # 153 checks, must be green before any deploy
node tests/verify-live.mjs  # 45 headless browser checks (390px + 1280px)
BASE_URL=https://ai-compute-marketplace.vercel.app node tests/verify-live.mjs  # live site
```

## Deploy

Static deployment to Vercel (team Rtumma756, project `prj_XEydb13AmePeU0DY54gadQp2Tq4S`) via `node scripts/deploy-vercel.mjs` (create_deployment API, files inlined). No Git link — push to GitHub for source, deploy via API.

- First deploy: `dpl_BjTENzM9QTG3jVjHnHvVbbG8pCYq` (Dec 4, 2026)
- Fix round (6 live tap-through bugs): `dpl_Gvr23KqjEq5hXo4ur57HvzvRAHA2` (Dec 4, 2026) — suite 90/90, headless 22/22 at 390px
