# ComputeGrid — data layer

The app never touches `localStorage` directly. Everything goes through the
store in `store.js`, which wraps an **adapter**. Two adapters exist:
browser `localStorage` (default, free, no server) and Supabase
(`adapters/supabase.js`, PostgREST over fetch, no SDK). Which one runs is
a config decision, not a rewrite: on boot the app fetches `/api/config`
(`api/config.js`), and `createAppStore()` in `store.js` picks the
Supabase adapter only when the config carries a Supabase URL + anon key.
With no keys set — the case today — the app runs on localStorage with
zero behaviour change and no errors. If the configured backend is
unreachable, the store falls back to localStorage for the session and
says so in a toast (`store.fallback`).

The store is async-ready: a Supabase adapter returns Promises from
`load()` / `save()` / `clear()`; a local adapter returns plain values.
`store.load()` returns the state directly for sync adapters (the
regression suite relies on this) and a Promise for async ones; `app.js`
awaits it either way. `save()` is fire-and-forget for async adapters —
the in-memory state is authoritative and a failed save is logged, never
thrown into the UI.

## The adapter interface

```js
adapter.load()  // -> raw state object | null (null = first run, seed it)
adapter.save(state)  // -> void (persist the whole state object)
adapter.clear() // -> void
```

The store (`createStore(adapter)`) adds the behaviour every adapter gets:

- `load()` — reads the adapter, migrates v1 → v2 in place (`migrateState`
  in `lib.js`), seeds on first run.
- `save()` — writes the current state back.
- `reset()` — restores the exact seed (providers, escrow ledger, listings).
- `state` — the live state object the app renders from.

## State shape (v2)

```js
{
  listings:     [{ id, provider, datacentre, region, gpu, vramGb, total,
                   available, maintenance, priceCents, uptimePct,
                   interconnect, storageTb, networkGbps, rating,
                   windowStart, windowEnd, paused }],
  reservations: [{ id, listingId, provider, datacentre, region, gpu, gpus,
                   hours, priceCents, totalCents, status, createdAt,
                   startedAt, startDate, paymentStatus }],
  seq: 1,                       // next reservation number (R0001…)
  providers:    [{ name, benchmarkScore, benchmarkRuns, benchmarkNote,
                   healthStatus, healthCheckedAt, healthNote,
                   uptimeHistory: [30 numbers], rating, reviewCount,
                   reviews: [{ author, rating, date, text }] }],
  escrowLedger: [{ id, reservationId, kind, amountCents, status,
                   createdAt, note }],
  paymentsConnected: false,    // true only after Stripe activation
  lastLiveTick: null            // ISO time of the last simulated tick
}
```

## Mapping to Supabase (`supabase/schema.sql`)

| State field | Table |
|---|---|
| `listings[]` | `listings` (provider via `provider_id`) |
| `reservations[]` | `bookings` (`account_id` null until auth exists) |
| `providers[]` | `providers` + `provider_uptime` + `reviews` |
| `escrowLedger[]` | `payments` (`stripe_payment_intent_id` null until Stripe) |
| `seq` | `bookings.id` sequence — generate server-side (`R` + padded counter) |
| `paymentsConnected` | Not stored — a server config flag, never carried from storage |

Rules a Supabase adapter must keep:

1. **Money is integer cents everywhere.** Never store floats for money.
   The adapter throws on a non-integer cent value instead of storing it.
2. **Availability is the live right-now count.** `available` drops the moment
   a reservation is created; the calendar derives per-day free GPUs from
   overlapping bookings (`dayFreeGpus` in `lib.js`).
3. **Verification is derived, never hand-set.** The `Verified` badge follows
   `isProviderVerified` (benchmark + health check run + ≥7 days uptime +
   ≥5 reviews). The adapter must not write a `verified` boolean.
4. **The tick is simulated.** `availabilityTick` moves one GPU per tick on
   demo data only. With the Supabase adapter active the tick is OFF
   (`app.js` skips it; the live line reads "shared catalogue · counts
   from the last sync") — real provider heartbeats replace it, and the
   adapter must not keep the random walk.
5. **Escrow stays `none` until Stripe is activated.** `paymentsConnected`
   is a server flag, never read from stored state (`migrateState` forces it
   false). `/api/config` reports the server capability separately: its
   `paymentsConnected: true` means "the server can place holds", not
   "the app takes holds" — the in-app flag stays false until the client
   card flow (Stripe.js Elements) exists.
6. **Pilot boundary (anon key).** The schema's RLS lets the anon key
   SELECT the catalogue (listings, providers, provider_uptime, reviews)
   but denies it ALL access to `bookings` and `payments`. So the adapter
   persists the catalogue in Supabase and keeps bookings, the escrow
   ledger and the reservation sequence in a localStorage mirror
   (`acm_state_v1_mirror`) on the device until Supabase Auth lands.
   Never weaken the RLS policies to get around this. First sync with an
   empty database writes the seed catalogue from `lib.js` (same ids
   `L1`–`L10`, same prices); a partial first sync (providers but no
   listings) seeds the listings only.
