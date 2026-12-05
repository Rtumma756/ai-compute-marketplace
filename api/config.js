/* GET /api/config — public runtime config for the browser.
   Returns ONLY values that are safe to ship to the browser: the Supabase
   URL + anon key (public by design) and the Stripe publishable key.
   The Stripe secret key and the webhook secret NEVER leave the server.
   - supabase: null until SUPABASE_URL + SUPABASE_ANON_KEY are set in Vercel.
     Until then the app runs on localStorage, exactly as today.
   - paymentsConnected: true only when STRIPE_SECRET_KEY is set, i.e. the
     server can actually place a hold. The app keeps its own
     paymentsConnected flag false until the client card flow (Stripe.js
     Elements confirming the PaymentIntent) exists — config alone never
     flips the in-app flag. See docs/STRIPE-ACTIVATION.md. */
module.exports = async (req, res) => {
  if (req.method !== 'GET') {
    res.status(405).json({ error: 'method_not_allowed' });
    return;
  }
  res.setHeader('Cache-Control', 'no-store');
  const supabaseUrl = process.env.SUPABASE_URL || null;
  const supabaseAnonKey = process.env.SUPABASE_ANON_KEY || null;
  res.status(200).json({
    supabase: supabaseUrl && supabaseAnonKey ? { url: supabaseUrl, anonKey: supabaseAnonKey } : null,
    stripePublishableKey: process.env.STRIPE_PUBLISHABLE_KEY || null,
    // Server-side capability only. The browser treats this as "the server
    // can place holds"; it does NOT set state.paymentsConnected (see above).
    paymentsConnected: Boolean(process.env.STRIPE_SECRET_KEY),
  });
};
