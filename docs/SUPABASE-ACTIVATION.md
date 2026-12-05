# Activating the real backend (Supabase)

Status: **CODE BUILT + DEPLOYED — NOT ACTIVATED.** The adapter
(`adapters/supabase.js`), the config endpoint (`api/config.js`) and the
async store wiring are live. No Supabase project exists, no account was
created, no keys are set, so no data leaves the browser: the app runs
100% on `localStorage` until every step below is finished. Do these in
order — each one is a decision only the user (Rakesh) can make, because
it creates an account in his name.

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

## Step 4 — Point the app at Supabase (agent, after steps 1–3)

The code is already built and deployed — this step is only the env vars:

1. Set the Vercel environment variables (Production) on the
   `ai-compute-marketplace` project — never in the repo, never in chat:
   - `SUPABASE_URL` (the Project URL from step 3)
   - `SUPABASE_ANON_KEY` (the anon public key from step 3)
2. Redeploy via `node scripts/deploy-vercel.mjs` (same as today) so the
   new deployment picks the variables up.
3. How it works: on boot the app fetches `/api/config`, which returns the
   URL + anon key. `store.js` (`createAppStore`) builds the store with
   `createSupabaseAdapter(url, anonKey)` from `adapters/supabase.js`
   instead of `createLocalStorageAdapter()`. With the vars unset the app
   keeps working exactly as today on localStorage — no errors, no
   behaviour change. If the backend is unreachable, the store falls back
   to localStorage for the session and says so in a toast.
4. First sync: on first load with an empty database, the adapter writes
   the seed listings + providers from `lib.js` (same ids `L1`–`L10`, same
   prices) so the demo data survives the move. Money stays integer cents;
   verification stays derived (`isProviderVerified` — no `verified`
   boolean is ever written); `paymentsConnected` stays false.
5. Verify live: listings load from Supabase (not localStorage), reset
   still restores the seed — then run the full regression suite + the
   headless check before calling it done.

**Pilot boundary — read before expecting full persistence:** the
schema's Row Level Security lets the anon key SELECT the catalogue
(listings, providers, uptime, reviews) but denies it ALL access to
`bookings` and `payments`. So with the anon key only, the catalogue is
shared across devices, but bookings, the escrow ledger and the
reservation sequence stay in a localStorage mirror on each device until
Supabase Auth lands (step 5). A booking does NOT create a row in
`bookings` yet — that needs Auth. The store interface is unchanged, so
moving those tables server-side is a one-line change once auth exists.
Never weaken the RLS policies to get around this.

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
