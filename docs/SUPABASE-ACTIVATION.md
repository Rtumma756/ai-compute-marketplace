# Activating the real backend (Supabase)

Status: **NOT done.** No Supabase project exists, no account was created,
no data leaves the browser. The app runs 100% on `localStorage` until every
step below is finished. Do these in order — each one is a decision only the
user (Rakesh) can make, because it creates an account in his name.

## Step 1 — Create the Supabase project (user)

1. Go to https://supabase.com and sign in (or create a free account).
2. New project → name it `computegrid` → pick a region (Canada: `ca-central-1`
   if offered, otherwise the closest) → set a database password and **save it
   somewhere safe** (password manager, not chat).
3. Wait for provisioning (~2 minutes). Free tier is enough for the pilot.

## Step 2 — Apply the schema (user or agent, ~2 minutes)

1. In the Supabase dashboard: **SQL Editor → New query**.
2. Paste the whole of `supabase/schema.sql` from this repo and **Run**.
3. Check: `providers` should have 5 rows (Equinix, Cologix, eStruxture,
   Flexential, NorthStack Compute). `listings` is empty until seeded —
   the seed `INSERT` in the schema covers providers only; listings are
   seeded by the adapter's first sync (see step 4).

## Step 3 — Get the keys (user)

1. **Settings → API**: copy the **Project URL** and the **anon public key**.
2. The **service role key** stays server-side only — it is never put in the
   browser bundle. For the pilot the anon key is enough for reads; writes go
   through the adapter with Row Level Security (see the schema policies).

## Step 4 — Point the app at Supabase (agent)

1. Create `adapters/supabase.js` implementing the adapter interface in
   `docs/DATA-LAYER.md` (`load` / `save` / `clear`) against the tables in
   `supabase/schema.sql`. Keep money in integer cents; keep verification
   derived (`isProviderVerified`); keep `paymentsConnected` false.
2. In `store.js`: `import { createSupabaseAdapter } from './adapters/supabase.js'`
   and build the store with it instead of `createLocalStorageAdapter()`.
3. First sync: on first load with an empty database, the adapter writes the
   seed listings + providers from `lib.js` (same ids `L1`–`L10`, same prices)
   so the demo data survives the move.
4. Deploy via `node scripts/deploy-vercel.mjs` (same as today).
5. Verify live: listings load from Supabase (not localStorage), a booking
   creates a row in `bookings`, reset still restores the seed — then run the
   full regression suite + the headless check before calling it done.

## Step 5 — Auth (later, before any real money or multi-user use)

- Turn on Supabase Auth (email magic link is the simplest free option).
- Fill `accounts` on first login; set `bookings.account_id` from the session.
- Tighten the RLS policies in the schema (they already deny anon access to
  `bookings`/`payments`; add provider-scoped write policies before
  providers can manage their own listings).

## What changes for users

- Nothing visible at first: same screens, same seed data, same flows.
- What it unlocks: listings and bookings shared across devices, real
  provider heartbeats replacing the simulated tick, and the Stripe escrow
  in Phase B (which needs a server for webhooks — see
  `docs/STRIPE-ACTIVATION.md`).
