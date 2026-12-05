/* POST /api/refund-hold — cancel the escrow hold on cancellation.
   Called when a reservation is cancelled: cancels the PaymentIntent, so
   the authorisation is released back to the buyer.
   Body: { paymentIntentId, bookingId }. Returns: { paymentIntentId, status }.
   With no STRIPE_SECRET_KEY set: 503 payments_not_connected.
   The local escrow ledger (lib.js refundEscrow) mirrors this — the
   webhook (payment_intent.canceled) is the source of truth. */
const { guard, readJson, sendError } = require('./_lib');
const { paymentsConfigured, validatePaymentIntentRequest, cancelPaymentIntent, StripeError } = require('./stripe-lib');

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
    const pi = await cancelPaymentIntent(process.env.STRIPE_SECRET_KEY, v.paymentIntentId);
    res.status(200).json({ paymentIntentId: pi.id, status: pi.status, bookingId: v.bookingId });
  } catch (e) {
    if (e instanceof StripeError) sendError(res, 502, 'stripe_error', e.message);
    else sendError(res, 500, 'server_error', 'Hold could not be refunded.');
  }
};
