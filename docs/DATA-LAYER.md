# ComputeGrid — data layer

The app never touches `localStorage` directly. Everything goes through the
store in `store.js`, which wraps an **adapter**. Today there is exactly one
adapter: browser `localStorage` (free, no account, no server). The Supabase
adapter is a config change, not a rewrite — this doc is the contract it must
meet.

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
2. **Availability is the live right-now count.** `available` drops the moment
   a reservation is created; the calendar derives per-day free GPUs from
   overlapping bookings (`dayFreeGpus` in `lib.js`).
3. **Verification is derived, never hand-set.** The `Verified` badge follows
   `isProviderVerified` (benchmark + health check run + ≥7 days uptime +
   ≥5 reviews). The adapter must not write a `verified` boolean.
4. **The tick is simulated.** `availabilityTick` moves one GPU per tick on
   demo data only. A Supabase adapter replaces it with real provider
   heartbeats — it must not keep the random walk.
5. **Escrow stays `none` until Stripe is activated.** `paymentsConnected`
   is a server flag, never read from stored state (`migrateState` forces it
   false).
