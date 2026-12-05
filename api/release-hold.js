/* POST /api/release-hold — capture the escrow hold on completion.
   Called when a reservation reaches `completed`: captures the
   PaymentIntent, so the held money becomes a payment to the provider.
   Body: { paymentIntentId, bookingId }. Returns: { paymentIntentId, status }.
   With no STRIPE_SECRET_KEY set: 503 payments_not_connected.
   The local escrow ledger (lib.js releaseEscrow) mirrors this — the
   webhook (payment_intent.succeeded) is the source of truth. */
const { guard, readJson, sendError } = require('./_lib');
const { paymentsConfigured, validatePaymentIntentRequest, capturePaymentIntent, StripeError } = require('./stripe-lib');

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
  const v = validatePaymentIntentRequest(body);
  if (!v.ok) { sendError(res, 400, v.error, v.reason); return; }
  try {
    const pi = await capturePaymentIntent(process.env.STRIPE_SECRET_KEY, v.paymentIntentId);
    res.status(200).json({ paymentIntentId: pi.id, status: pi.status, bookingId: v.bookingId });
  } catch (e) {
    if (e instanceof StripeError) sendError(res, 502, 'stripe_error', e.message);
    else sendError(res, 500, 'server_error', 'Hold could not be released.');
  }
};
