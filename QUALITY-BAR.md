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
- Usage progress: 5h into 10h = 50%, caps at 100%, 0% before active.
- Seed data: 10 Toronto-area listings, 268 GPUs listed, cheapest H100 $2.25/GPU-hr (Cologix, North York).

## Regression suite

`node tests/regression.mjs` — 67 checks, all pure-logic (lib.js). Run: `npm run regression` or `node tests/regression.mjs`.

PHONE items (verified on the user's phone, never from desktop):
- Swipe between the 3 steps; 390px layout with no overflow; tap flows (filter → reserve → confirm → bookings badge).

## Gate

Suite green on Dec 4, 2026: **67 passed, 0 failed** before first deploy.
