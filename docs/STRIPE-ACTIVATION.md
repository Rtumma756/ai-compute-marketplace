# Activating payments (Stripe, escrow-style holds)

Status: **NOT connected.** No Stripe keys exist in this project, no payment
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

## Step 3 — Server routes (agent)

The static site needs a tiny backend for Stripe (Vercel serverless
functions, same project — no new hosting):

- `POST /api/create-hold` — takes a booking id + amount (cents). Creates a
  **PaymentIntent with `capture_method: 'manual'`** (authorise only — this
  IS the escrow hold) and returns its `client_secret`. Validates the amount
  against the booking total server-side; never trusts the client's number.
- `POST /api/release-hold` — called when a reservation completes. Captures
  the PaymentIntent (`paymentIntents.capture`) — the hold becomes a payment
  to the provider. Writes a `release` row to the `payments` table.
- `POST /api/refund-hold` — called when a reservation is cancelled.
  Cancels the PaymentIntent (`paymentIntents.cancel`) — the hold is released
  back to the buyer. Writes a `refund` row to `payments`.
- Each route mirrors the escrow state machine already in `lib.js`
  (`createEscrowHold` / `releaseEscrow` / `refundEscrow`) and the
  `payments` table in `supabase/schema.sql` — same states, same ledger.

## Step 4 — Webhook (agent)

1. Stripe dashboard → **Developers → Webhooks → Add endpoint**:
   `https://ai-compute-marketplace.vercel.app/api/stripe-webhook`.
2. Events to listen for: `payment_intent.amount_capturable_updated`,
   `payment_intent.succeeded`, `payment_intent.canceled`,
   `charge.refunded`.
3. Copy the **signing secret** (`whsec_…`) into `STRIPE_WEBHOOK_SECRET`.
4. The webhook handler verifies the signature, then updates the booking's
   `payment_status` (held → released / refunded) — the webhook is the source
   of truth, not the browser, because a buyer can close the tab mid-flow.

## Step 5 — Prove it in test mode (agent + user)

1. Use Stripe's test cards: `4242 4242 4242 4242` (succeeds),
   `4000 0000 0000 9995` (fails — proves the failure path).
2. Book → hold appears in the Stripe dashboard as an uncaptured
   PaymentIntent and in the Provider tab's escrow ledger as `held`.
3. Provider marks the reservation complete → hold is captured → ledger
   shows `released`, dashboard shows a payment.
4. Cancel a held booking → hold is cancelled → ledger shows `refunded`,
   buyer sees the authorisation drop.
5. Only when all four pass in test mode, repeat with live keys.

## Escrow rules (already in the code — do not change them at activation)

- A hold is placed at booking for the **full booking total**, nothing more.
- A hold is released **only** when the reservation reaches `completed`.
- A hold is refunded **only** when the reservation is `cancelled`.
- A hold can never be released and refunded. The ledger is append-only.
- No hold, no booking: if the hold fails, the reservation is not created.
