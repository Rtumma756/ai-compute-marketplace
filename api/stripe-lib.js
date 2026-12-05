/* ComputeGrid — Stripe escrow helpers (server only, Node CommonJS).
   Zero dependencies on purpose: the project deploys by uploading files
   (scripts/deploy-vercel.mjs) with no build step and no node_modules, so
   the Stripe API is called over plain fetch and the webhook signature is
   verified with node:crypto — no stripe SDK to install.
   Money is integer cents everywhere. Currency is CAD (Toronto marketplace).
   See docs/STRIPE-ACTIVATION.md for the escrow rules these helpers enforce. */
const crypto = require('node:crypto');

const STRIPE_API = 'https://api.stripe.com/v1';
// Sanity cap, not a business limit: the largest single booking the seed
// catalogue can produce is 64 GPUs x 720h x $20/GPU-hr = $921,600, so $2M
// leaves headroom while rejecting absurd/abusive amounts outright.
const MAX_HOLD_CENTS = 200_000_000;
const CURRENCY = 'cad';

function paymentsConfigured() {
  return Boolean(process.env.STRIPE_SECRET_KEY);
}

// --- request validation -------------------------------------------------
// The route validates shape + bounds. It cannot check the amount against
// the booking total server-side yet: bookings live in the browser (and,
// once Supabase is wired, behind RLS the anon key cannot read). When the
// service-key DB path exists, re-check amountCents against
// bookings.total_cents here and reject mismatches — see
// docs/STRIPE-ACTIVATION.md.
function validateHoldRequest(body) {
  if (!body || typeof body !== 'object') return { error: 'bad_request', reason: 'JSON body required.' };
  const { bookingId, amountCents } = body;
  if (typeof bookingId !== 'string' || !bookingId.trim()) {
    return { error: 'bad_request', reason: 'bookingId is required.' };
  }
  if (!Number.isInteger(amountCents) || amountCents <= 0) {
    return { error: 'bad_request', reason: 'amountCents must be a positive integer (cents).' };
  }
  if (amountCents > MAX_HOLD_CENTS) {
    return { error: 'bad_request', reason: `amountCents exceeds the ${MAX_HOLD_CENTS} cap.` };
  }
  return { ok: true, bookingId: bookingId.trim(), amountCents };
}

function validatePaymentIntentRequest(body) {
  if (!body || typeof body !== 'object') return { error: 'bad_request', reason: 'JSON body required.' };
  const { paymentIntentId, bookingId } = body;
  if (typeof paymentIntentId !== 'string' || !paymentIntentId.startsWith('pi_')) {
    return { error: 'bad_request', reason: 'paymentIntentId must be a Stripe PaymentIntent id (pi_…).' };
  }
  if (typeof bookingId !== 'string' || !bookingId.trim()) {
    return { error: 'bad_request', reason: 'bookingId is required.' };
  }
  return { ok: true, paymentIntentId, bookingId: bookingId.trim() };
}

// One hold per booking: the same booking id always reuses the same
// idempotency key, so a double-click or a retried request cannot create
// two PaymentIntents for one reservation.
function holdIdempotencyKey(bookingId) {
  return `computegrid-hold-${bookingId}`;
}

// --- Stripe REST client (raw fetch, no SDK) ------------------------------
class StripeError extends Error {
  constructor(status, message) {
    super(message);
    this.name = 'StripeError';
    this.status = status;
  }
}

async function stripeRequest(secret, method, path, params = {}, idempotencyKey = null, fetchImpl = fetch) {
  const headers = {
    Authorization: `Bearer ${secret}`,
    'Content-Type': 'application/x-www-form-urlencoded',
  };
  if (idempotencyKey) headers['Idempotency-Key'] = idempotencyKey;
  const res = await fetchImpl(`${STRIPE_API}${path}`, {
    method,
    headers,
    body: new URLSearchParams(params).toString(),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = data?.error?.message || `Stripe request failed (${res.status}).`;
    throw new StripeError(res.status, msg);
  }
  return data;
}

// Authorise-only hold (this IS the escrow hold): the money is reserved on
// the buyer's card and captured only when the reservation completes.
async function createPaymentIntent(secret, { bookingId, amountCents }, fetchImpl = fetch) {
  return stripeRequest(secret, 'POST', '/payment_intents', {
    amount: String(amountCents),
    currency: CURRENCY,
    capture_method: 'manual',
    'metadata[booking_id]': bookingId,
    'metadata[product]': 'computegrid-escrow-hold',
  }, holdIdempotencyKey(bookingId), fetchImpl);
}

// Capture the hold — the money moves to the provider. Only on completion.
async function capturePaymentIntent(secret, paymentIntentId, fetchImpl = fetch) {
  return stripeRequest(secret, 'POST', `/payment_intents/${encodeURIComponent(paymentIntentId)}/capture`, {}, null, fetchImpl);
}

// Cancel the hold — the authorisation is released back to the buyer.
// Only on cancellation.
async function cancelPaymentIntent(secret, paymentIntentId, fetchImpl = fetch) {
  return stripeRequest(secret, 'POST', `/payment_intents/${encodeURIComponent(paymentIntentId)}/cancel`, {}, null, fetchImpl);
}

// --- webhook signature verification (Stripe docs, manual HMAC) ----------
// Header: t=<timestamp>,v1=<hex hmac>. Signed payload: `${t}.${rawBody}`.
// Tolerance: 5 minutes, same as Stripe's own libraries.
function verifyStripeSignature(rawBody, signatureHeader, secret, nowSeconds = Math.floor(Date.now() / 1000)) {
  if (!rawBody || !signatureHeader || !secret) return false;
  const parts = {};
  for (const kv of String(signatureHeader).split(',')) {
    const [k, v] = kv.split('=');
    if (k && v) parts[k.trim()] = v.trim();
  }
  const t = Number(parts.t);
  const v1 = parts.v1;
  if (!Number.isFinite(t) || !v1) return false;
  if (Math.abs(nowSeconds - t) > 300) return false;
  const expected = crypto
    .createHmac('sha256', secret)
    .update(`${t}.${rawBody.toString('utf-8')}`, 'utf-8')
    .digest('hex');
  const a = Buffer.from(v1, 'utf-8');
  const b = Buffer.from(expected, 'utf-8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

// Map a verified Stripe event to the escrow action it means. The webhook
// is the source of truth for payment status — the browser is not, because
// a buyer can close the tab mid-flow. Unknown event types: no action.
function routeStripeEvent(event) {
  if (!event || typeof event.type !== 'string') return { action: null };
  const pi = event.data?.object || {};
  const bookingId = pi.metadata?.booking_id || null;
  const paymentIntentId = typeof pi.id === 'string' ? pi.id : null;
  switch (event.type) {
    case 'payment_intent.amount_capturable_updated':
      return { action: 'held', bookingId, paymentIntentId };
    case 'payment_intent.succeeded':
      return { action: 'released', bookingId, paymentIntentId };
    case 'payment_intent.canceled':
      return { action: 'refunded', bookingId, paymentIntentId };
    case 'charge.refunded':
      return { action: 'refunded', bookingId, paymentIntentId };
    default:
      return { action: null };
  }
}

module.exports = {
  MAX_HOLD_CENTS,
  CURRENCY,
  StripeError,
  paymentsConfigured,
  validateHoldRequest,
  validatePaymentIntentRequest,
  holdIdempotencyKey,
  stripeRequest,
  createPaymentIntent,
  capturePaymentIntent,
  cancelPaymentIntent,
  verifyStripeSignature,
  routeStripeEvent,
};
