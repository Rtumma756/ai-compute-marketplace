# Activating payments (Stripe, escrow-style holds)

Status: **ROUTES BUILT + DEPLOYED — NOT connected.** The server routes
(`api/create-hold.js`, `api/release-hold.js`, `api/refund-hold.js`,
`api/stripe-webhook.js`, shared helpers in `api/stripe-lib.js` and
`api/_lib.js`) are live. No Stripe keys exist in this project, no payment
is taken, and the escrow state machine in `lib.js` refuses every hold while
`paymentsConnected` is false. The UI shows "Payments not connected" and the
Provider tab's escrow ledger is empty. **Do not take real payments until
every step below is done.**

## Why the user's Stripe account is the blocker

The user's Stripe account ("Atkins international", `acct_1UeH0EHmcQjRYdI2`,
live mode) is **not onboarded** — charges and payouts are disabled. Until
onboarding is finished, Stripe cannot take a hold in live mode at all, even
with keys. Test mode works without onboarding and is the right place to
prove the flow first.

## Step 1 — Finish Stripe onboarding (user, Stripe dashboard)

1. Sign in at https://dashboard.stripe.com (account "Atkins international").
2. Complete onboarding: business details, tax info, bank account for payouts.
   (Tax is already ACTIVE on the account; charges/payouts are what is
   disabled.)
3. Confirm the dashboard shows **Charges: enabled** and **Payouts: enabled**
   before going live. Until then, use **test mode only**.

## Step 2 — Keys (user, then agent sets them in Vercel)

1. Stripe dashboard → **Developers → API keys**.
2. In **test mode** first: copy the **publishable key** (`pk_test_…`) and the
   **secret key** (`sk_test_…`). Live keys (`pk_live_…` / `sk_live_…`) only
   after step 1 is complete and the test flow is proven end-to-end.
3. Keys are set as Vercel environment variables (Production) — never
   committed to the repo, never pasted into chat:
   - `STRIPE_PUBLISHABLE_KEY`
   - `STRIPE_SECRET_KEY`
   - `STRIPE_WEBHOOK_SECRET` (step 4)
   The browser bundle only ever sees the publishable key. The secret key
   lives in server routes only.

## Step 3 — Server routes (agent — DONE, deployed Dec 4, 2026)

The static site has a tiny backend for Stripe (Vercel serverless
functions, same project — no new hosting). No Stripe SDK: the project
deploys by uploading files with no build step and no node_modules, so
the routes call the Stripe REST API over plain fetch and verify webhook
signatures with node:crypto (`api/stripe-lib.js`).

- `POST /api/create-hold` — takes a booking id + amount (cents). Creates a
  **PaymentIntent with `capture_method: 'manual'`** (authorise only — this
  IS the escrow hold) and returns its `client_secret`. One hold per
  booking: the idempotency key is derived from the booking id, so a
  double-click cannot create two holds.
- `POST /api/release-hold` — called when a reservation completes. Captures
  the PaymentIntent (`paymentIntents.capture`) — the hold becomes a payment
  to the provider.
- `POST /api/refund-hold` — called when a reservation is cancelled.
  Cancels the PaymentIntent (`paymentIntents.cancel`) — the hold is released
  back to the buyer.
- Each route mirrors the escrow state machine already in `lib.js`
  (`createEscrowHold` / `releaseEscrow` / `refundEscrow`) and the
  `payments` table in `supabase/schema.sql` — same states, same ledger.
  The local ledger entry records the PaymentIntent id
  (`createEscrowHold(state, id, { paymentIntentId })`).
- With no `STRIPE_SECRET_KEY` set, every route answers
  `503 payments_not_connected` and never calls Stripe. All routes are
  behind the same-site + per-IP rate-limit guard (`api/_lib.js`, same
  pattern as the ad-maker).

**Amount validation — what the routes can and cannot check yet:** the
routes validate shape + bounds (positive integer cents, under the
$2M sanity cap). They cannot yet check the amount against the booking
total server-side: bookings live in the browser (and, once Supabase is
wired, behind RLS the anon key cannot read). When the service-key DB
path exists, re-check `amountCents` against `bookings.total_cents` in
`api/stripe-lib.js validateHoldRequest` and reject mismatches — the
client must never be trusted on the amount.

**Still to build (not part of this round): the client card flow.** The
routes return a `client_secret`, but no card form exists yet: the
booking sheet needs Stripe.js Elements to collect the card and confirm
the PaymentIntent, and only then is the hold actually placed. Until
that lands, `state.paymentsConnected` stays false even when the server
keys are set — `/api/config` reports the server capability separately
(`paymentsConnected: true` means "the server can place holds", not
"the app takes holds").

## Step 4 — Webhook (agent — handler DONE; endpoint registration is the user's step)

1. Stripe dashboard → **Developers → Webhooks → Add endpoint**:
   `https://ai-compute-marketplace.vercel.app/api/stripe-webhook`.
2. Events to listen for: `payment_intent.amount_capturable_updated`,
   `payment_intent.succeeded`, `payment_intent.canceled`,
   `charge.refunded`.
3. Copy the **signing secret** (`whsec_…`) into `STRIPE_WEBHOOK_SECRET`.
4. The webhook handler (`api/stripe-webhook.js`) verifies the signature
   (HMAC-SHA256, 5-minute tolerance), then routes the event to the
   escrow action (held → released / refunded) — the webhook is the source
   of truth, not the browser, because a buyer can close the tab mid-flow.
   When `SUPABASE_SERVICE_ROLE_KEY` is set, the handler also PATCHes the
   booking's `payment_status` in Supabase; until then it verifies,
   routes, acknowledges (200) and logs — it does not write to the
   database, because the anon key cannot update bookings (RLS).

## Step 5 — Prove it in test mode (agent + user — WAITS ON KEYS)

1. Use Stripe's test cards: `4242 4242 4242 4242` (succeeds),
   `4000 0000 0000 9995` (fails — proves the failure path).
2. Book → hold appears in the Stripe dashboard as an uncaptured
   PaymentIntent and in the Provider tab's escrow ledger as `held`.
3. Provider marks the reservation complete → hold is captured → ledger
   shows `released`, dashboard shows a payment.
4. Cancel a held booking → hold is cancelled → ledger shows `refunded`,
   buyer sees the authorisation drop.
5. Only when all four pass in test mode, repeat with live keys.
   **Not done yet: no test keys exist, so the live proving waits on
   step 2.** The routes themselves are proven by the regression suite
   with a stubbed Stripe (capture_method manual, idempotency key,
   capture/cancel paths, signature verification).

## Escrow rules (already in the code — do not change them at activation)

- A hold is placed at booking for the **full booking total**, nothing more.
- A hold is released **only** when the reservation reaches `completed`.
- A hold is refunded **only** when the reservation is `cancelled`.
- A hold can never be released and refunded. The ledger is append-only.
- No hold, no booking: if the hold fails, the reservation is not created.
