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

- Static site: `index.html` + `styles.css` + `app.js` (ES module) + `lib.js` (pure logic, shared with tests). No build step, no backend, no sign-in.
- All data in the browser (`localStorage`, key `acm_state_v1`). Seeded with 10 realistic Toronto-area listings (268 GPUs). "Reset demo" restores the seed.
- Money is integer cents everywhere — pricing math is exact.

## Tests

```
node tests/regression.mjs   # 90 checks, must be green before any deploy
```

## Deploy

Static deployment to Vercel (team Rtumma756) via the `create_deployment` API with the files inlined. No Git link — push to GitHub for source, deploy via API.

- First deploy: `dpl_BjTENzM9QTG3jVjHnHvVbbG8pCYq` (Dec 4, 2026)
- Fix round (6 live tap-through bugs): `dpl_Gvr23KqjEq5hXo4ur57HvzvRAHA2` (Dec 4, 2026) — suite 90/90, headless 22/22 at 390px
