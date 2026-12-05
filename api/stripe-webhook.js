/* POST /api/stripe-webhook — Stripe event receiver (escrow source of truth).
   Stripe dashboard → Developers → Webhooks → endpoint:
   https://ai-compute-marketplace.vercel.app/api/stripe-webhook
   Events: payment_intent.amount_capturable_updated, payment_intent.succeeded,
   payment_intent.canceled, charge.refunded.
   The handler verifies the Stripe-Signature header (HMAC-SHA256, manual —
   no SDK) and only then trusts the event. The webhook is the source of
   truth for payment status, not the browser, because a buyer can close
   the tab mid-flow.
   Booking updates: when SUPABASE_SERVICE_ROLE_KEY is set, the handler
   PATCHes the booking's payment_status in Supabase (held → released /
   refunded) via PostgREST. Until that key exists the handler verifies,
   routes and acknowledges the event and logs it — it does NOT write to
   the database, because the anon key cannot update bookings (RLS, see
   supabase/schema.sql). A verified event always gets HTTP 200 so Stripe
   does not retry it. */
const crypto = require('node:crypto');
const { verifyStripeSignature, routeStripeEvent } = require('./stripe-lib');

module.exports = async (req, res) => {
  if (req.method !== 'POST') { res.status(405).json({ error: 'method_not_allowed' }); return; }
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!secret) {
    res.status(503).json({ error: 'payments_not_connected', reason: 'STRIPE_WEBHOOK_SECRET is not set (docs/STRIPE-ACTIVATION.md).' });
    return;
  }
  // Raw body — the signature is computed over the exact bytes.
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const raw = Buffer.concat(chunks);
  const signature = req.headers['stripe-signature'];
  if (!verifyStripeSignature(raw, signature, secret)) {
    res.status(400).json({ error: 'bad_signature', reason: 'Stripe-Signature verification failed.' });
    return;
  }
  let event;
  try {
    event = JSON.parse(raw.toString('utf-8'));
  } catch {
    res.status(400).json({ error: 'bad_request', reason: 'Webhook body must be valid JSON.' });
    return;
  }
  const routed = routeStripeEvent(event);
  let stored = false;
  // Persist the payment status only with the service key. The anon key
  // cannot update bookings (RLS denies it by design).
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const supabaseUrl = process.env.SUPABASE_URL;
  if (routed.action && routed.bookingId && serviceKey && supabaseUrl) {
    try {
      const r = await fetch(`${supabaseUrl.replace(/\/$/, '')}/rest/v1/bookings?id=eq.${encodeURIComponent(routed.bookingId)}`, {
        method: 'PATCH',
        headers: {
          apikey: serviceKey,
          Authorization: `Bearer ${serviceKey}`,
          'Content-Type': 'application/json',
          Prefer: 'return=minimal',
        },
        body: JSON.stringify({ payment_status: routed.action }),
      });
      stored = r.ok;
      if (!r.ok) console.warn('ComputeGrid webhook: Supabase update failed', r.status, routed.bookingId);
    } catch (e) {
      console.warn('ComputeGrid webhook: Supabase update threw', String(e).slice(0, 200));
    }
  } else if (routed.action && routed.bookingId) {
    // No service key yet: acknowledge + log. The in-app ledger is updated
    // by the provider flow; the webhook becomes authoritative once the
    // service key is set.
    console.log(`ComputeGrid webhook: ${event.type} -> ${routed.action} for ${routed.bookingId} (not stored — no SUPABASE_SERVICE_ROLE_KEY)`);
  }
  res.status(200).json({ received: true, type: event.type, action: routed.action, stored });
};
