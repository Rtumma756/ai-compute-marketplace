/* POST /api/create-hold — place the escrow hold for a booking.
   Creates a Stripe PaymentIntent with capture_method: 'manual'
   (authorise only — this IS the hold). The money is captured only when
   the reservation completes (POST /api/release-hold) and released back
   when it is cancelled (POST /api/refund-hold).
   Body: { bookingId, amountCents } — amount in integer cents, full booking
   total, nothing more. Returns: { clientSecret, paymentIntentId } — the
   client confirms the PaymentIntent with the buyer's card (Stripe.js
   Elements, not built yet) and the hold is placed.
   With no STRIPE_SECRET_KEY set: 503 payments_not_connected, no Stripe
   call is made, nothing is charged. See docs/STRIPE-ACTIVATION.md. */
const { guard, readJson, sendError } = require('./_lib');
const { paymentsConfigured, validateHoldRequest, createPaymentIntent, StripeError } = require('./stripe-lib');

module.exports = async (req, res) => {
  if (req.method !== 'POST') { res.status(405).json({ error: 'method_not_allowed' }); return; }
  if (!guard(req, res)) return;
  if (!paymentsConfigured()) {
    sendError(res, 503, 'payments_not_connected', 'Stripe is not connected — finish onboarding and set the Stripe keys in Vercel (docs/STRIPE-ACTIVATION.md).');
    return;
  }
  let body;
  try {
    body = await readJson(req);
  } catch {
    sendError(res, 400, 'bad_request', 'Request body must be valid JSON.');
    return;
  }
  const v = validateHoldRequest(body);
  if (!v.ok) { sendError(res, 400, v.error, v.reason); return; }
  try {
    const pi = await createPaymentIntent(process.env.STRIPE_SECRET_KEY, {
      bookingId: v.bookingId,
      amountCents: v.amountCents,
    });
    res.status(200).json({ clientSecret: pi.client_secret, paymentIntentId: pi.id, status: pi.status });
  } catch (e) {
    if (e instanceof StripeError) sendError(res, 502, 'stripe_error', e.message);
    else sendError(res, 500, 'server_error', 'Hold could not be placed.');
  }
};
