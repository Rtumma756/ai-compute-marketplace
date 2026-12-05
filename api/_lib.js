/* Shared helpers for the ComputeGrid serverless routes. Keys live in env
   only, never in the client bundle, never in logs. Same pattern as the
   ad-maker api/_lib.js (same-site check + per-IP rate limit). */
const WINDOW_MS = 60 * 1000;
const MAX_PER_WINDOW = 20; // best-effort per-IP guard (warm instances only)
const hits = new Map(); // ip -> [timestamps]

function rateLimited(ip) {
  const now = Date.now();
  const list = (hits.get(ip) || []).filter((t) => now - t < WINDOW_MS);
  if (list.length >= MAX_PER_WINDOW) return true;
  list.push(now);
  hits.set(ip, list);
  return false;
}

function clientIp(req) {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string') return fwd.split(',')[0].trim();
  return req.socket?.remoteAddress || 'unknown';
}

function sameSite(req) {
  const origin = req.headers.origin;
  if (!origin) return true; // curl / same-origin fetches send none
  try {
    const host = new URL(origin).hostname;
    return host === 'localhost' || host.endsWith('.vercel.app');
  } catch { return false; }
}

function guard(req, res) {
  if (!sameSite(req)) { res.status(403).json({ error: 'forbidden' }); return false; }
  if (rateLimited(clientIp(req))) { res.status(429).json({ error: 'rate_limited' }); return false; }
  return true;
}

async function readJson(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const text = Buffer.concat(chunks).toString('utf-8');
  if (!text) return {};
  return JSON.parse(text);
}

// Raw body (Buffer) — the Stripe webhook needs the exact bytes to verify
// the signature; parsing to JSON first would break verification.
async function readRawBody(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  return Buffer.concat(chunks);
}

function sendError(res, status, error, reason) {
  res.status(status).json({ error, ...(reason ? { reason } : {}) });
}

module.exports = { guard, readJson, readRawBody, sendError };
